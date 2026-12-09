
/**
 * GOOGLE APPS SCRIPT — TRANSPORTADOR DE NÓMINAS
 * Bar La Marbella
 * Cuenta ejecutora: marbellaremote@gmail.com
 *
 * Requisitos:
 * - Servicio avanzado Drive API v3
 * - Propiedad WEBHOOK_SECRET configurada
 *
 * Mantiene los dos webhooks de nóminas y añade un webhook privado de documentación laboral.
 */

var CONFIG = {
  SENDER_EMAIL: 'gpierola@sevenlawfirm.com',
  PERSONAL_EMAIL: 'hhector7722@gmail.com',
  REMOTE_EMAIL: 'marbellaremote@gmail.com',

  NEXT_API_URL:
    'https://marbella-app.vercel.app/api/webhooks/nominas',

  NEXT_API_URL_SUMMARY:
    'https://marbella-app.vercel.app/api/webhooks/nominas-summary',

  NEXT_API_URL_DOCUMENTS:
    'https://marbella-app.vercel.app/api/webhooks/employee-documents',

  ADMIN_EMAIL: 'hhector7722@gmail.com',

  LABEL_PROCESADO: 'nominas/procesada',
  LABEL_ERROR: 'nominas/error',

  SEARCH_AFTER: '2026/11/09',
  MIN_MESSAGE_DATE: '2026-11-09T00:00:00+01:00',

  PAGE_SIZE: 30,
  MAX_RUNTIME_MS: 240000,
  // Nombres exactos de PDF verificados como ajenos a nóminas.
  // Añadir aquí los falsos positivos futuros, sin comodines.
  EXCLUDED_EXACT_FILENAMES: [
    'CEM_Mar_Bella_fibra_plano_vectorial_empresa_sin_card.pdf',
    'Fra.Sim_29458.pdf',
    'Sollicitud_canalitzacio_CEM_Mar_Bella_A4_vertical.pdf',
    'A261111 EL FOGO TORRAT SL B09761628 (260000396).pdf'
  ],

  // Solo si se ha comprobado manualmente que un PDF es una nómina
  // individual que el clasificador no reconoce. No omite el control DNI.
  CONFIRMED_PAYROLL_FILENAMES: [],
  // Clasificación confirmada por nombre; no exime de verificar identidad.
  CONFIRMED_CONTRACT_FILENAMES: [
    'HOMET RUIZ GUILLEN CONVERSION A INDEFIDO 03-10-26.pdf',
    'LUCIA RODERO PEREZ CONVERSION A INDEFIDO 03-10-26.pdf',
    'PAU ACOSTA GUIRIGUET CONTRATO 502 13-11-26.pdf'
  ],
  CONFIRMED_NOTICE_FILENAMES: [
    'ALTA PAU ACOSTA GUIRIGUET 13-11-26.pdf',
    'Baja fin actividad 24-11.pdf'
  ],

  EXCLUDED_FILENAME_REGEXES: [
    /\breg(?:istro)?\b[\s\S]*\bjornada\b/i,
    /\bjornada\b[\s\S]*\breg(?:istro)?\b/i
  ],

  // Exclusivamente nombres identificables como resumen.
  // No incluir "Nomina" ni "Nominas" individualmente.
  SUMMARY_PATTERNS: [
    'Costes de empresa',
    'Costes de empres',
    'Costes de emrpesa',
    'Resumen de nomina',
    'Resumen de nominas',
    'Resumen nomina',
    'Resumen nominas',
    'Resumen de costes',
    'Relacion nominal de trabajadores'
  ]
};


// ============================================================
// FUNCIÓN PRINCIPAL
// ============================================================

function procesarNominasEntrantes() {

  var lock = LockService.getScriptLock();

  if (!lock.tryLock(5000)) {
    Logger.log(
      'Otra ejecución sigue activa; se omite esta ejecución.'
    );
    return;
  }

  var start = Date.now();

  try {

    var props = PropertiesService.getScriptProperties();
    var secret = props.getProperty('WEBHOOK_SECRET');

    if (!secret) {
      throw new Error(
        'Falta WEBHOOK_SECRET en las propiedades del script.'
      );
    }

    var labelOk = _getOrCreateLabel(
      CONFIG.LABEL_PROCESADO
    );

    var labelError = _getOrCreateLabel(
      CONFIG.LABEL_ERROR
    );

    var remitentes = [
      CONFIG.SENDER_EMAIL,
      CONFIG.PERSONAL_EMAIL,
      CONFIG.REMOTE_EMAIL
    ];

    var fromQuery = remitentes.map(function(email) {
      return 'from:' + email;
    }).join(' OR ');

    // No utilizar is:unread.
    // No excluir hilos previamente etiquetados.
    var query =
      '(' + fromQuery + ')' +
      ' has:attachment filename:pdf' +
      ' after:' + CONFIG.SEARCH_AFTER +
      ' -in:trash -in:spam';

    var cursor = parseInt(
      props.getProperty('NOMINAS_SCAN_CURSOR') || '0',
      10
    );

    if (isNaN(cursor) || cursor < 0) {
      cursor = 0;
    }

    var threads = GmailApp.search(
      query,
      cursor,
      CONFIG.PAGE_SIZE
    );

    // Reiniciar recorrido al alcanzar el final.
    if (threads.length === 0 && cursor > 0) {
      cursor = 0;

      threads = GmailApp.search(
        query,
        0,
        CONFIG.PAGE_SIZE
      );
    }

    if (threads.length === 0) {
      props.deleteProperty('NOMINAS_SCAN_CURSOR');

      Logger.log(
        'Sin correos candidatos en el período configurado.'
      );
      return;
    }

    var completados = 0;

    for (var i = 0; i < threads.length; i++) {

      if (_sinTiempo(start)) {
        break;
      }

      var resultado;

      try {

        resultado = _procesarHiloNominas(
          threads[i],
          remitentes,
          secret,
          props,
          labelOk,
          labelError,
          start
        );

      } catch (err) {

        Logger.log(
          'Error procesando hilo ' +
          threads[i].getId() +
          ': ' + err
        );

        try {
          threads[i].addLabel(labelError);
        } catch (ignore) {}

        _reportarError(
          props,
          'HILO_' + threads[i].getId(),
          'ERROR EN HILO',
          String(err),
          '(conversación de Gmail)'
        );

        resultado = {
          interrumpido: false,
          falloHilo: true
        };
      }

      if (resultado.interrumpido) {
        break;
      }

      if (!resultado.falloHilo) {
        var hiloAlertKey = _claveAlerta('HILO_' + threads[i].getId(), 'ERROR EN HILO');
        if (props.getProperty(hiloAlertKey)) props.deleteProperty(hiloAlertKey);
      }
      completados++;
    }

    if (
      completados === threads.length &&
      threads.length < CONFIG.PAGE_SIZE
    ) {

      props.deleteProperty('NOMINAS_SCAN_CURSOR');

    } else {

      props.setProperty(
        'NOMINAS_SCAN_CURSOR',
        String(cursor + completados)
      );
    }

    Logger.log(
      'Hilos revisados: ' + completados +
      '. Siguiente posición: ' +
      (cursor + completados)
    );

  } catch (err) {

    Logger.log(
      'FALLO GENERAL de procesarNominasEntrantes: ' +
      err
    );

    // Permitir que Google notifique errores generales.
    throw err;

  } finally {

    lock.releaseLock();

  }
}


// ============================================================
// PROCESAMIENTO DE CONVERSACIONES
// ============================================================

function _procesarHiloNominas(
  thread, remitentes, secret, props, labelOk, labelError, start
) {
  var messages = thread.getMessages();
  var minimo = new Date(CONFIG.MIN_MESSAGE_DATE).getTime();
  var huboPDF = false;
  var huboNomina = false;
  var huboError = false;

  for (var m = 0; m < messages.length; m++) {
    if (_sinTiempo(start)) return { interrumpido: true };
    var msg = messages[m];
    if (msg.getDate().getTime() < minimo) continue;
    if (!_esRemitentePermitido(msg.getFrom(), remitentes)) continue;

    var attachments = msg.getAttachments({ includeInlineImages: false });
    var nominasDelMensaje = 0;
    var excluidosDelMensaje = 0;
    var errorDelMensaje = false;

    for (var a = 0; a < attachments.length; a++) {
      if (_sinTiempo(start)) return { interrumpido: true };
      var att = attachments[a];
      var filename = att.getName() || 'sin_nombre.pdf';
      var mime = (att.getContentType() || '').toLowerCase();
      if (mime !== 'application/pdf' && !/\.pdf$/i.test(filename)) continue;
      huboPDF = true;
      var identity = msg.getId() + '_' + a;

      try {
        var bytes = att.getBytes();
        var docKey = 'NOMINA_DOC_' + _sha256(bytes);
        identity = docKey;
        var state = props.getProperty(docKey);
        var confirmado = _tipoConfirmado(filename);

        // Un OK histórico nunca se reenvía ni se altera.
        if (state === 'OK') {
          huboNomina = true;
          nominasDelMensaje++;
          _limpiarAlertasDocumento(props, identity);
          continue;
        }

        // Las exclusiones explícitas tienen prioridad sobre la revisión OCR.
        if (_shouldExcludeAttachmentByFilename(filename) ||
            (state === 'EXCLUDED_V3' && !confirmado)) {
          if (state !== 'EXCLUDED_V3') {
            props.setProperty(docKey, 'EXCLUDED_V3');
            _limpiarAlertasDocumento(props, identity);
          }
          excluidosDelMensaje++;
          Logger.log('Excluido de documentación laboral: ' + filename);
          continue;
        }

        // Una clasificación dudosa requiere revisión humana, no OCR infinito.
        // Añadir el nombre exacto a una de las listas CONFIG para resolverla.
        if (state === 'REVIEW_V3' && !confirmado && !_esResumenPorNombre(filename)) {
          huboError = true;
          errorDelMensaje = true;
          _reportarError(props, identity, 'REVISIÓN DE TIPO DOCUMENTAL',
            _detalleRevision(), filename);
          continue;
        }

        var resultado = _entregarPDFNominas(msg, filename, bytes, secret, confirmado);
        if (resultado === 'EXCLUDED') {
          props.setProperty(docKey, 'EXCLUDED_V3');
          _limpiarAlertasDocumento(props, identity);
          excluidosDelMensaje++;
          Logger.log('Excluido por contenido: ' + filename);
          continue;
        }
        if (resultado === 'REVIEW') {
          props.setProperty(docKey, 'REVIEW_V3');
          huboError = true;
          errorDelMensaje = true;
          _reportarError(props, identity, 'REVISIÓN DE TIPO DOCUMENTAL',
            _detalleRevision(), filename);
          continue;
        }
        if (resultado !== 'OK') throw new Error('Resultado de entrega desconocido.');

        // Solo confirmar tras HTTP 2xx. Conserva el contrato original.
        props.setProperty(docKey, 'OK');
        _limpiarAlertasDocumento(props, identity);
        huboNomina = true;
        nominasDelMensaje++;
      } catch (err) {
        huboError = true;
        errorDelMensaje = true;
        Logger.log('Error en ' + filename + ': ' + err);
        var detalle = String(err);
        var categoria = detalle.indexOf('REVISIÓN DE IDENTIDAD:') !== -1
          ? 'REVISIÓN DE IDENTIDAD' : 'ERROR PROCESANDO PDF';
        _reportarError(props, identity, categoria, detalle, filename);
      }
    }

    // No cambiar el estado de lectura de documentos ajenos o dudosos.
    if (nominasDelMensaje > 0 && !errorDelMensaje && excluidosDelMensaje === 0) {
      msg.markRead();
    }
  }

  if (huboPDF) {
    if (huboError) {
      thread.addLabel(labelError);
      thread.removeLabel(labelOk);
    } else {
      thread.removeLabel(labelError);
      if (huboNomina) thread.addLabel(labelOk);
      else thread.removeLabel(labelOk);
    }
  }
  return { interrumpido: false };
}

function _detalleRevision() {
  return 'No se ha podido confirmar el tipo de PDF. No se ha enviado a Marbella App. ' +
    'Añade el nombre exacto a EXCLUDED_EXACT_FILENAMES, CONFIRMED_PAYROLL_FILENAMES, ' +
    'CONFIRMED_CONTRACT_FILENAMES o CONFIRMED_NOTICE_FILENAMES según corresponda. ' +
    'La incidencia se resolverá en el siguiente recorrido del script.';
}


// ============================================================
// ENVÍO DE DOCUMENTOS A MARBELLA-APP
// ============================================================

function _entregarPDFNominas(
  msg,
  filename,
  bytes,
  secret,
  confirmado
) {

  var isSummary = !confirmado && _esResumenPorNombre(filename);
  var tipo = isSummary ? 'SUMMARY' : null;

  // Mantener exactamente los campos existentes.
  var payload = {
    fileBase64: Utilities.base64Encode(bytes),
    filename: filename,
    emailDate: msg.getDate().toISOString()
  };

  var targetUrl;

  if (isSummary) {

    targetUrl = CONFIG.NEXT_API_URL_SUMMARY;

    Logger.log(
      'Resumen de nóminas: ' + filename
    );

  } else {

    var ocrText = _extraerTextoPDF(
      bytes,
      filename
    );

    tipo = confirmado || _clasificarDocumentoLaboral(filename, ocrText);
    if (tipo === 'EXCLUDED' || tipo === 'REVIEW') return tipo;

    if (tipo === 'PAYROLL') {
      var dni = extractDNIFromText(ocrText);
      if (!dni) throw new Error('No se detectó un DNI/NIE válido y único en la nómina.');
      payload.extractedDni = dni;
      targetUrl = CONFIG.NEXT_API_URL;
    } else if (tipo === 'CONTRACT' || tipo === 'NOTICE') {
      // El servidor decide el destinatario. No elegir el primer DNI de un contrato.
      payload.tipo = tipo === 'CONTRACT' ? 'contrato' : 'comunicado';
      payload.ocrText = ocrText;
      targetUrl = CONFIG.NEXT_API_URL_DOCUMENTS;
    } else {
      throw new Error('Clasificación documental desconocida.');
    }
  }

  var response = UrlFetchApp.fetch(
    targetUrl,
    {
      method: 'post',

      headers: {
        Authorization: 'Bearer ' + secret
      },

      contentType: 'application/json',

      payload: JSON.stringify(payload),

      muteHttpExceptions: true
    }
  );

  var status = response.getResponseCode();

  if (status === 422 && (tipo === 'CONTRACT' || tipo === 'NOTICE')) {
    var identityError;
    try { identityError = JSON.parse(response.getContentText()); } catch (ignore) {}
    throw new Error('REVISIÓN DE IDENTIDAD: ' + (identityError && identityError.error || 'Destinatario pendiente de verificar.'));
  }

  if (status < 200 || status >= 300) {

    throw new Error(
      'Webhook HTTP ' +
      status +
      ': ' +
      response.getContentText().substring(0, 900)
    );
  }

  if (tipo === 'CONTRACT' || tipo === 'NOTICE') {
    var result;
    try { result = JSON.parse(response.getContentText()); } catch (ignore) {}
    if (!result || result.success !== true) throw new Error('Webhook documental sin confirmación de guardado.');
  }
  Logger.log('ENTREGA OK: ' + filename + ' → ' + tipo);
  return 'OK';
}


// ============================================================
// EXTRACCIÓN OCR MEDIANTE DRIVE API V3
// ============================================================

function _extraerTextoPDF(bytes, filename) {

  var fileId = null;

  try {

    var blob = Utilities.newBlob(
      bytes,
      'application/pdf',
      filename
    );

    var converted = Drive.Files.create(
      {
        name: 'OCR_TEMP_' + filename,
        mimeType:
          'application/vnd.google-apps.document'
      },
      blob,
      {
        fields: 'id',
        ocrLanguage: 'es'
      }
    );

    if (!converted || !converted.id) {

      throw new Error(
        'Drive no devolvió el ID del documento OCR.'
      );
    }

    fileId = converted.id;

    var text = '';
    var lastErr = null;

    // Reintentar la apertura si el documento
    // todavía no está disponible.
    for (var attempt = 0; attempt < 3; attempt++) {

      try {

        text = DocumentApp
          .openById(fileId)
          .getBody()
          .getText();

        lastErr = null;
        break;

      } catch (err) {

        lastErr = err;

        if (attempt < 2) {

          Utilities.sleep(
            1200 * (attempt + 1)
          );

        }
      }
    }

    if (lastErr) {
      throw lastErr;
    }

    if (!text || !text.trim()) {

      throw new Error(
        'OCR sin texto legible.'
      );
    }

    return text;

  } finally {

    // Eliminar siempre el documento temporal,
    // también cuando falla la lectura.
    if (fileId) {

      try {

        Drive.Files.remove(fileId);

      } catch (cleanupError) {

        Logger.log(
          'No se pudo borrar OCR temporal ' +
          fileId +
          ': ' +
          cleanupError
        );

      }
    }
  }
}


// ============================================================
// NORMALIZACIÓN DE NOMBRES
// ============================================================

function _normalizeFilenameForMatch(name) {

  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}


// ============================================================
// EXCLUSIONES
// ============================================================

function _nombreExactoEnLista(filename, list) {
  // Igualdad del nombre completo; sin coincidencias parciales ni comodines.
  // Se toleran diferencias de mayúsculas, Unicode y espacios exteriores.
  var name = String(filename || '').normalize('NFC').trim().toLowerCase();
  return list.some(function(item) {
    return String(item).normalize('NFC').trim().toLowerCase() === name;
  });
}

function _shouldExcludeAttachmentByFilename(filename) {
  if (_nombreExactoEnLista(filename, CONFIG.EXCLUDED_EXACT_FILENAMES)) return true;
  var normalized = _normalizeFilenameForMatch(filename);
  return CONFIG.EXCLUDED_FILENAME_REGEXES.some(function(regex) {
    return regex.test(normalized);
  });
}

// Clasificación conservadora. Un nombre genérico o un DNI no bastan.
// Si no hay evidencia suficiente, REVIEW: nunca se descarta por ausencia de texto.
function _clasificarDocumentoNominas(text) {
  var t = _normalizeFilenameForMatch(text);
  var titulo = /\b(?:recibo (?:individual )?(?:justificativo )?(?:del? )?(?:pago de )?salarios|recibo de salario|rebut de salaris|rebut salarial|nomina|nomines)\b/.test(t);
  var devengos = /\b(?:(?:total|t) (?:de )?devengad[oa]s?|total devengos|total meritat|total meritacions|total meritats)\b/.test(t);
  var deducciones = /\b(?:(?:total|t) (?:a deducir|deducir|de deducciones|deducciones|descomptes|deduccions)|total deduit)\b/.test(t);
  var liquido = /\b(?:liquido (?:total )?(?:a percibir|a cobrar)|total liquido|liquid (?:total )?(?:a percebre|a cobrar)|total liquid)\b/.test(t);
  var bases = /\b(?:base (?:de )?cotizacion|bases (?:de )?cotizacion|base (?:de )?contingencias comunes|base (?:de )?cotitzacio|bases (?:de )?cotitzacio|base (?:de )?contingencies comunes)\b/.test(t);
  var salario = /\b(?:salario base|sou base|salari base|percepciones salariales|percepcions salarials)\b/.test(t);
  var core = [devengos, deducciones, liquido].filter(Boolean).length;
  var payroll = (core >= 2 && (titulo || bases || salario || core === 3)) ||
    (titulo && core >= 1 && (bases || salario)) ||
    (core >= 1 && bases && salario);

  // Excluir solo ante evidencia documental positiva, no por falta de señales
  // de nómina. Las señales contradictorias se envían a revisión.
  var contrato = /\b(?:contrato de trabajo|contracte de treball|conversion (?:de contrato )?(?:temporal )?a indefinido|transformacion (?:de contrato )?(?:temporal )?(?:en|a) indefinido)\b/.test(t) &&
    /\b(?:clausulas|clausules|servicio publico de empleo|sepe|contratacion|contrato indefinido|contracte indefinit)\b/.test(t);
  var afiliacion = /\b(?:resolucion (?:sobre|de) (?:reconocimiento de )?(?:alta|baja)|justificante de (?:alta|baja)|solicitud de (?:alta|baja)|comunicacion de (?:alta|baja))\b/.test(t) &&
    /\b(?:tesoreria general de la seguridad social|regimen general|numero de afiliacion|codigo de cuenta de cotizacion)\b/.test(t);
  var factura = /\b(?:factura(?: simplificada)?|factura rectificativa)\b/.test(t) &&
    /\b(?:base imponible|base tributaria)\b/.test(t) &&
    /\b(?:total factura|importe total|total a pagar|cuota iva|iva repercutido|total iva)\b/.test(t);
  var ajeno = contrato || afiliacion || factura;

  if (payroll && ajeno) return 'REVIEW';
  if (payroll) return 'PAYROLL';
  if (ajeno && core === 0 && !titulo) return contrato ? 'CONTRACT' : afiliacion ? 'NOTICE' : 'EXCLUDED';
  return 'REVIEW';
}


function _tipoConfirmado(filename) {
  var matches = [];
  if (_nombreExactoEnLista(filename, CONFIG.CONFIRMED_PAYROLL_FILENAMES)) matches.push('PAYROLL');
  if (_nombreExactoEnLista(filename, CONFIG.CONFIRMED_CONTRACT_FILENAMES)) matches.push('CONTRACT');
  if (_nombreExactoEnLista(filename, CONFIG.CONFIRMED_NOTICE_FILENAMES)) matches.push('NOTICE');
  if (matches.length > 1) throw new Error('Archivo confirmado en más de una lista.');
  return matches[0] || null;
}

function _clasificarDocumentoLaboral(filename, text) {
  var n = _normalizeFilenameForMatch(filename);
  var t = _normalizeFilenameForMatch(text);
  var base = _clasificarDocumentoNominas(text);
  var liquidacion = /\b(?:liquidacion (?:adicional|complementaria)|liquidacio (?:addicional|complementaria)|documento (?:de )?(?:saldo y )?finiquito)\b/;
  var resolucionTGSS = /\b(?:reconocer (?:el alta|la baja)|(?:resolucion|justificante|solicitud|comunicacion) (?:sobre |de |del )?(?:reconocimiento de )?(?:alta|baja))\b/.test(t) && /\btesoreria general de la seguridad social\b/.test(t);
  if (liquidacion.test(t) || resolucionTGSS) return 'NOTICE';
  var cambio = /\b(?:reduccion|ampliacion|aumento|incremento|disminucion|modificacion|variacion|cambio|reduccio|ampliacio|modificacio|variacio|canvi)\b.{0,80}\b(?:jornada|horas|hores|horario|horari|coeficiente|condiciones laborales|condicions laborals)\b/;
  var aviso = /\b(?:alta|baja|baixa)\b.{0,60}\b(?:laboral|seguridad social|seguretat social|trabajador|treballador|afiliacion|fin actividad)\b|\b(?:comunicado|comunicacion|comunicacio)\b.{0,60}\b(?:laboral|jornada|horas|hores|trabajador|treballador)\b/;
  var conversion = /\b(?:conversion|transformacion|conversio|transformacio)\b.{0,80}\b(?:indefinido|indefinit)\b/;
  var contratoNombre = /\b(?:contrato de trabajo|contracte de treball|contrato (?:indefinido|temporal|\d{3})|contracte (?:indefinit|temporal|\d{3}))\b/;
  var cambioContenido = cambio.test(t) && /\b(?:trabajador|treballador|empleado|empresa|seguridad social|seguretat social)\b/.test(t);
  var afiliacionNombre = /^(?:alta|baja|baixa)\b/.test(n) && /\b(?:tesoreria general de la seguridad social|seguretat social|numero de afiliacion|codigo de cuenta de cotizacion|fecha real de alta|fecha de baja)\b/.test(t);
  var notice = cambio.test(n) || aviso.test(n) || afiliacionNombre || (cambioContenido && /\b(?:comunicacion|comunicado|acuerdo|anexo|variacion de datos|solicitud|notificacion)\b/.test(t));
  var contract = conversion.test(n) || contratoNombre.test(n) || base === 'CONTRACT';
  if (base === 'PAYROLL') return (notice || contract) ? 'REVIEW' : 'PAYROLL';
  if (base === 'EXCLUDED') return (notice || contract) ? 'REVIEW' : 'EXCLUDED';
  // Las conversiones pertenecen a contratos; las variaciones de jornada a comunicados.
  if (conversion.test(n)) return 'CONTRACT';
  if (notice) return 'NOTICE';
  if (contract) return 'CONTRACT';
  if (base === 'NOTICE') return 'NOTICE';
  return 'REVIEW';
}

// ============================================================
// CLASIFICACIÓN DE RESÚMENES
// ============================================================

function _esResumenPorNombre(filename) {

  var normalized =
    _normalizeFilenameForMatch(filename);

  return CONFIG.SUMMARY_PATTERNS.some(
    function(pattern) {

      return normalized.indexOf(
        _normalizeFilenameForMatch(pattern)
      ) !== -1;

    }
  );
}


// ============================================================
// VALIDACIÓN DE DNI Y NIE
// ============================================================

function isValidDNI(dni) {

  var str = String(
    dni || ''
  ).toUpperCase();

  if (
    !/^(?:\d{8}|[XYZ]\d{7})[A-Z]$/.test(str)
  ) {
    return false;
  }

  var validChars =
    'TRWAGMYFPDXBNJZSQVHLCKE';

  var digits = str
    .slice(0, -1)
    .replace(/^X/, '0')
    .replace(/^Y/, '1')
    .replace(/^Z/, '2');

  return (
    str.slice(-1) ===
    validChars.charAt(
      parseInt(digits, 10) % 23
    )
  );
}


// ============================================================
// EXTRACCIÓN SEGURA DEL DNI/NIE
// ============================================================

function extractDNIFromText(text) {

  var matches = String(
    text || ''
  ).toUpperCase().match(
    /\b(?:[XYZ][\s.\-]?[0-9]{7,8}|[0-9]{7,8})[\s.\-]?[A-Z]\b/g
  ) || [];

  var unique = {};

  matches.forEach(function(value) {

    var dni = value.replace(
      /[\s.\-]/g,
      ''
    );

    // Corregir posible cero extra tras X/Y/Z.
    if (/^[XYZ]0\d{7}[A-Z]$/.test(dni)) {

      dni =
        dni.charAt(0) +
        dni.substring(2);

    }

    // Admitir DNI de siete cifras con cero inicial.
    if (/^\d{7}[A-Z]$/.test(dni)) {

      dni = '0' + dni;

    }

    if (isValidDNI(dni)) {

      unique[dni] = true;

    }
  });

  var candidates = Object.keys(unique);

  // No elegir arbitrariamente entre varios DNI.
  if (candidates.length > 1) {

    throw new Error(
      'El PDF contiene varios DNI/NIE válidos: ' +
      candidates.join(', ') +
      '. Requiere revisión manual.'
    );
  }

  return candidates.length === 1
    ? candidates[0]
    : null;
}


// ============================================================
// VALIDACIÓN DE REMITENTES
// ============================================================

function _esRemitentePermitido(
  from,
  allowed
) {

  var text = String(
    from || ''
  ).trim().toLowerCase();

  var match = text.match(
    /<\s*([^<>\s]+)\s*>/
  );

  var address = match
    ? match[1]
    : text;

  return allowed.some(function(mail) {

    return address === mail.toLowerCase();

  });
}


// ============================================================
// IDENTIFICADOR SHA-256
// ============================================================

function _sha256(value) {

  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    value
  );

  return Utilities
    .base64EncodeWebSafe(digest)
    .replace(/=+$/, '');
}


// ============================================================
// CONTROL DE TIEMPO
// ============================================================

function _sinTiempo(start) {

  return (
    Date.now() - start >=
    CONFIG.MAX_RUNTIME_MS
  );
}


// ============================================================
// NOTIFICACIÓN DE ERRORES
// ============================================================

function _claveAlerta(identity, tipo) {
  return 'NOMINA_ALERT_V2_' + _sha256(identity + '|' + tipo);
}

function _limpiarAlertasDocumento(props, identity) {
  ['ERROR PROCESANDO PDF', 'REVISIÓN DE TIPO DOCUMENTAL', 'REVISIÓN DE IDENTIDAD'].forEach(function(tipo) {
    var key = _claveAlerta(identity, tipo);
    if (props.getProperty(key)) props.deleteProperty(key);
  });
}

function _reportarError(props, identity, tipo, detalle, filename) {
  var key = _claveAlerta(identity, tipo);
  // Un aviso por incidencia abierta y tipo. Los errores reales siguen
  // reintentándose; la alerta se rearma cuando el documento se resuelve.
  if (props.getProperty(key)) return;

  var subject = tipo.indexOf('REVISIÓN') === 0
    ? '[REVISIÓN DOCUMENTACIÓN LABORAL] ' + filename
    : '[ERROR DOCUMENTACIÓN LABORAL] ' + filename;
  var body = 'Archivo: ' + filename +
    '\nTipo: ' + tipo +
    '\nDetalle: ' + detalle +
    '\nFecha: ' + new Date().toISOString();

  try {
    GmailApp.sendEmail(CONFIG.ADMIN_EMAIL, subject, body);
    props.setProperty(key, 'SENT');
  } catch (err) {
    Logger.log('También falló el envío o registro de la alerta: ' + err);
  }
}


// ============================================================
// ETIQUETAS GMAIL
// ============================================================

function _getOrCreateLabel(name) {

  return (
    GmailApp.getUserLabelByName(name) ||
    GmailApp.createLabel(name)
  );
}


// Ejecutar manualmente una vez tras guardar esta versión, antes de lanzar
// procesarNominasEntrantes. No borra OK ni secretos; la versión V3 reconsidera una vez las antiguas exclusiones y revisiones.
function reiniciarRecorridoNominas() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('Hay otra ejecución activa.');
  try {
    PropertiesService.getScriptProperties().deleteProperty('NOMINAS_SCAN_CURSOR');
    Logger.log('Recorrido reiniciado. No se han enviado documentos ni correos.');
  } finally {
    lock.releaseLock();
  }
}