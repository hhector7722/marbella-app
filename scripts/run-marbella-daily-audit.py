#!/usr/bin/env python3
"""Generate and verify one privately archived Marbella daily audit."""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from cryptography.hazmat.primitives import serialization

BASE = 'https://feqjbwxkelpgzsdiphei.supabase.co/functions/v1'
ROOT = Path('/opt/marbella-audit')
REPORTS = ROOT / 'reports'
KEY = ROOT / 'private/audit.pem'
RENDERER = ROOT / 'render-marbella-daily-audit.py'
LOGO = ROOT / 'logo-white.png'


def request(url, headers, body=None):
    req = Request(url, data=body, headers=headers, method='POST' if body is not None else 'GET')
    try:
        with urlopen(req, timeout=60) as response:
            return response.status, response.read()
    except HTTPError as error:
        raise RuntimeError(f'endpoint returned HTTP {error.code}') from None


def signed(key, message):
    return key.sign(message.encode()).hex()


def euros(value):
    return f'{value:,.2f}'.replace(',', '_').replace('.', ',').replace('_', '.') + ' €'


def prepare(feed):
    day = feed['day']
    if feed.get('version') != 1 or not isinstance(feed.get('tickets'), list):
        raise ValueError('invalid data feed')
    gross = float(feed['gross'])
    count = int(feed['ticket_count'])
    if count != len(feed['tickets']) or abs(sum(float(x[1]) for x in feed['tickets']) - gross) > .01:
        raise ValueError('ticket reconciliation failed')
    net = feed.get('net_sales')
    history = feed.get('previous_same_weekdays') or []
    comparison = None
    if len(history) == 4 and feed.get('comparison_status') == 'complete':
        baseline = sum(float(x['gross']) for x in history) / 4
        if baseline > 0:
            comparison = (gross / baseline - 1) * 100
    labor_status = feed.get('labor_status')
    labor_ok = labor_status in ('verified-current-ssot', 'estimated-current-ssot')
    cards = [
        ['VENTAS BRUTAS', euros(gross), f'{comparison:+.1f}%'.replace('.', ',') if comparison is not None else ''],
        ['VENTA NETA', euros(float(net)) if net is not None else 'No verificada', ''],
        ['TICKETS', str(count), euros(gross / count) + '/ticket' if count else ''],
        ['MANO DE OBRA', f"{float(feed['labor_pct']):.1f}%".replace('.', ',') if labor_ok else 'No verificada',
         euros(float(feed['labor_cost'])) if labor_ok else ''],
    ]
    conclusions = []
    valid_shifts = [s for s in feed.get('shifts') or [] if s.get('a') and s.get('b') and s['b'] > s['a']]
    if valid_shifts and feed['tickets']:
        first_shift = min(s['a'] for s in valid_shifts)
        last_shift = max(s['b'] for s in valid_shifts)
        first_sale = min(t[0] for t in feed['tickets'])
        last_sale = max(t[0] for t in feed['tickets'])
        conclusions.append(['Apertura', f'Primer fichaje {first_shift[:5]}; primera venta {first_sale[:5]}.'])
        conclusions.append(['Cierre', f'Última venta {last_sale[:5]}; último fichaje {last_shift[:5]}.'])
    if comparison is None:
        conclusions.append(['Comparativa', 'Historial equivalente insuficiente para calcular una variación fiable.'])
    else:
        conclusions.append(['Comparativa', f'Ventas {comparison:+.1f}% frente a la media de cuatro días equivalentes.'])
    if feed.get('net_status') != 'closing-reconciled':
        conclusions.append(['Cierre', 'La venta neta no consta conciliada con los tickets.'])
    if not labor_ok:
        conclusions.append(['Mano de obra', 'Dato no verificado; se omite el porcentaje laboral.'])
    else:
        qualifier = 'estimado' if labor_status == 'estimated-current-ssot' else 'verificado'
        conclusions.append(['Mano de obra', f"Coste {qualifier}: {euros(float(feed['labor_cost']))}; {float(feed['labor_pct']):.1f}% sobre venta neta.".replace('.', ',')])
    if feed.get('incomplete_shifts'):
        conclusions.append(['Fichajes', f"{int(feed['incomplete_shifts'])} turnos incompletos; no se imputan horas faltantes."])
    if feed.get('product_status') == 'no-lines':
        conclusions.append(['Productos', 'Sin líneas de ticket disponibles para ordenar productos.'])
    return {'day': day, 'weather': feed.get('weather') or '', 'cards': cards,
            'tickets': feed['tickets'], 'shifts': feed.get('shifts') or [],
            'products': feed.get('products') or [], 'photos': feed.get('photos') or [],
            'conclusions': conclusions[:5]}


def main():
    yesterday = datetime.now(ZoneInfo('Europe/Madrid')).date() - timedelta(days=1)
    day = date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else yesterday
    if not yesterday - timedelta(days=2) <= day <= yesterday:
        raise ValueError('day outside authorized window')
    day = day.isoformat()
    if not KEY.is_file() or not RENDERER.is_file():
        raise RuntimeError('server audit setup incomplete')
    key = serialization.load_pem_private_key(KEY.read_bytes(), password=None)
    REPORTS.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(REPORTS, 0o700)
    output = REPORTS / f'{day}.png'
    if output.exists():
        png = output.read_bytes()
    else:
        stamp = str(int(time.time()))
        data_url = f'{BASE}/audit-daily-data?{urlencode({"dia": day})}'
        signature = signed(key, f'marbella-audit-data-v1\n{day}\n{stamp}')
        _, raw = request(data_url, {'x-audit-time': stamp, 'x-audit-signature': signature})
        feed = json.loads(raw)
        if feed.get('day') != day:
            raise ValueError('wrong day returned')
        report = prepare(feed)
        with tempfile.TemporaryDirectory(prefix='audit-', dir=ROOT) as temp:
            source = Path(temp) / 'data.json'
            generated = Path(temp) / 'report.png'
            source.write_text(json.dumps(report, ensure_ascii=False))
            os.chmod(source, 0o600)
            env = dict(os.environ)
            if LOGO.is_file():
                env['AUDIT_LOCAL_LOGO'] = str(LOGO)
            subprocess.run([sys.executable, str(RENDERER), str(source), str(generated)],
                           env=env, check=True, stdout=subprocess.DEVNULL)
            png = generated.read_bytes()
    if not png.startswith(b'\x89PNG\r\n\x1a\n') or png[16:24] != bytes.fromhex('000004d8000006da'):
        raise ValueError('invalid report image')
    digest = hashlib.sha256(png).hexdigest()
    stamp = str(int(time.time()))
    message = f'marbella-audit-v1\n{day}\n{stamp}\n{digest}'
    archive_url = f'{BASE}/audit-daily-archive?{urlencode({"dia": day})}'
    status, raw = request(archive_url, {'Content-Type': 'image/png', 'Content-Length': str(len(png)),
                                       'x-audit-time': stamp, 'x-audit-sha256': digest,
                                       'x-audit-signature': signed(key, message)}, png)
    result = json.loads(raw)
    if status not in (200, 201) or result.get('sha256') != digest or result.get('bytes') != len(png):
        raise RuntimeError('archive verification failed')
    output.write_bytes(png)
    os.chmod(output, 0o600)
    display_time = str(int(time.time()))
    display_sig = signed(key, f'marbella-audit-image-v1\n{day}\n{display_time}')
    image_url = f'{BASE}/audit-daily-image?{urlencode({"dia": day, "t": display_time, "s": display_sig})}'
    print(json.dumps({'day': day, 'path': str(output), 'sha256': digest,
                      'bytes': len(png), 'archive': result['result'], 'image_url': image_url}))


if __name__ == '__main__':
    main()
