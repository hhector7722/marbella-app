param(
  [Parameter(Mandatory=$true)][ValidateRange(1,999)][int]$Table,
  [Parameter(Mandatory=$true)][ValidateRange(1,999999)][int]$CustomerCode,
  [Parameter(Mandatory=$true)][ValidateLength(1,180)][string]$CustomerName,
  [Parameter(Mandatory=$true)][ValidateRange(0,40)][int]$Pager,
  [switch]$ByCode,
  [switch]$Tpv2,
  [switch]$ProbeOnly
)
# Interacts with BDP's native sales screen only. Never executes Mesa while
# a table is selected, never commits an order, dispatches print or takes payment.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class BdpHabitualDesktop {
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point p);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
 [DllImport("user32.dll")] public static extern void mouse_event(uint flags,uint x,uint y,uint data,UIntPtr extra);
 [StructLayout(LayoutKind.Sequential)] public struct Point {public int X,Y; public Point(int x,int y){X=x;Y=y;}}
}
'@
$script:PosId=0
$script:stage='idle'
$script:pendingDialog=$false
$ae=[Windows.Automation.AutomationElement]
function Front {
  $handle=[BdpHabitualDesktop]::GetForegroundWindow()
  [uint32]$found=0
  [void][BdpHabitualDesktop]::GetWindowThreadProcessId($handle,[ref]$found)
  if($found -ne $script:PosId) { throw 'foreground' }
  $ae::FromHandle($handle)
}
function Find-Node($root,[scriptblock]$match) {
  $hits=@($root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition) |
    Where-Object { !$_.Current.IsOffscreen -and (& $match $_.Current) })
  if($hits.Count -ne 1){throw 'control'}
  $hits[0]
}
function Sale {
  $root=Front
  $r=$root.Current.BoundingRectangle
  if($root.Current.Name.Trim() -notlike 'Tpv T*ctil' -or $r.X -ne 0 -or $r.Y -ne 0 -or $r.Width -ne 1024 -or $r.Height -ne 768){throw 'layout'}
  $root
}
function Box($root,$x,$y,$w,$h) {
  Find-Node $root {param($c) $r=$c.BoundingRectangle; $r.X -eq $x -and $r.Y -eq $y -and $r.Width -eq $w -and $r.Height -eq $h}
}
function Sidebar($root,$text) {
  Find-Node $root {param($c) $c.Name -ceq $text -and $c.BoundingRectangle.X -ge 825 -and $c.BoundingRectangle.Y -lt 649}
}
function Table-Number($root) {(Box $root 124 293 72 21).Current.Name.Trim()}
function Customer-State($root) {
  (Find-Node $root {param($c) $c.Name -match '^Cliente: [0-9]+$' -and $c.BoundingRectangle.Y -ge 748}).Current.Name.Trim()
}
function Click-Control($root,$element) {
  if((Front).Current.NativeWindowHandle -ne $root.Current.NativeWindowHandle){throw 'window moved'}
  $r=$element.Current.BoundingRectangle
  if($r.IsEmpty -or $r.Width -le 3 -or $r.Height -le 3){throw 'missing control'}
  $x=[int]($r.X+$r.Width/2);$y=[int]($r.Y+$r.Height/2)
  $p=[BdpHabitualDesktop+Point]::new($x,$y)
  $target=[BdpHabitualDesktop]::WindowFromPoint($p)
  [uint32]$found=0
  [void][BdpHabitualDesktop]::GetWindowThreadProcessId($target,[ref]$found)
  if($found -ne $script:PosId){throw 'covered control'}
  [Windows.Forms.Cursor]::Position=[Drawing.Point]::new($x,$y)
  [BdpHabitualDesktop]::mouse_event(2,0,0,0,[UIntPtr]::Zero)
  [BdpHabitualDesktop]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
  Start-Sleep -Milliseconds 180
}
function Go-Page($direction) {
  $root=Sale
  $x=if($direction -eq 'next'){953}else{825}
  Click-Control $root (Box $root $x 649 64 64)
}
function Confirm-Label($root,$s) {
  Find-Node $root {param($c) $c.Name -ceq $s -and $c.BoundingRectangle.Y -gt 540}
}
function Empty-OrderGrid {
  # BDP's owner-drawn order lines expose no accessible names. Check the
  # previously validated, solid-white layout and fail closed on any overlay.
  $bmp=New-Object Drawing.Bitmap(460,245)
  $g=[Drawing.Graphics]::FromImage($bmp)
  try {
    $g.CopyFromScreen(8,33,0,0,$bmp.Size)
    for($y=2;$y -lt 240;$y+=2){
      for($x=2;$x -lt 458;$x+=3){
        if($bmp.GetPixel($x,$y).ToArgb() -ne -1){return $false}
      }
    }
    return $true
  } finally {$g.Dispose();$bmp.Dispose()}
}
function Pending-Balance-Pattern([string]$name) {
  '^EL CLIENTE '+[regex]::Escape($name)+' TIENE (?:[0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+),[0-9]{2} \u20AC PENDIENTES EN DOCUMENTOS DEL TPV\.$'
}
function Is-ApprovedPriceNotice([string]$message,[string[]]$approved) {
  # Only exact full messages locally verified on this BDP installation.
  if($approved -cnotcontains $message){return $false}
  if($message -notmatch '\b(?:tarifa|precio|preu)\b'){return $false}
  if($message -match '^[\s]*$|[?\u00BF\r\n]|\b(?:confirm\w*|seleccion\w*|elij\w*|escog\w*|cambi\w*|modific\w*|recalcul\w*|dese\w*|cobr\w*|pag\w*|autoriz\w*|override)\b'){
    return $false
  }
  return $true
}
function Read-ApprovedPriceNotices {
  # Empty by default. Populate at TPV1 only after observing the exact notice.
  if([string]::IsNullOrWhiteSpace($env:BDP_HABITUAL_PRICE_NOTICES_JSON)){return @()}
  try {
    $json=$env:BDP_HABITUAL_PRICE_NOTICES_JSON.Trim()
    if(!$json.StartsWith('[') -or !$json.EndsWith(']')){return @()}
    $parsed=ConvertFrom-Json -InputObject $json -ErrorAction Stop
    $values=@($parsed | Where-Object { $null -ne $_ })
    if($values.Count -gt 12){return @()}
    foreach($value in $values){
      if($value -isnot [string] -or $value.Length -gt 250){return @()}
    }
    return $values
  } catch {return @()}
}
function Prepare {
  if($ByCode -and ($CustomerCode -gt 499 -or $Table -ne 500+$CustomerCode)){throw 'Invalid customer table'}
  $p=@(Get-Process TpvNet -ErrorAction Stop | Where-Object {$_.SessionId -eq (Get-Process -Id $PID).SessionId})
  if($p.Count -ne 1){throw 'session'}
  if($ProbeOnly -and !$Tpv2){throw 'probe terminal'}
  if($Tpv2 -and (!$ByCode -or $env:COMPUTERNAME -ine 'TPV2' -or
      $env:BDP_TPV2_NATIVE_LAYOUT_VERIFIED -cne '1' -or
      $p[0].Path -ine 'C:\Bdp-Net\NetHos\Prog\TpvNet.exe')){throw 'terminal'}

  $script:PosId=$p[0].Id
  $root=Sale
  $subtotal=(Box $root 626 309 191 31).Current.Name.Trim()
  $wanted='Cliente: '+$CustomerCode
  $currentTable=Table-Number $root
  $currentCustomer=Customer-State $root
  $sameAccount=$currentTable -eq [string]$Table -and $currentCustomer -eq $wanted
  if((!$sameAccount -and ($currentTable -ne '' -or $currentCustomer -ne 'Cliente: 0')) -or
      $subtotal -notin @('','0,00') -or !(Empty-OrderGrid) -or
      (Box $root 502 5 313 25).Current.Name.Trim() -ne ''){throw 'Till not idle'}
  if($ProbeOnly){
    # Read-only: require an empty till and the expected first-page customer control.
    if($sameAccount){throw 'Till not idle'}
    $null=Sidebar $root 'Cliente'
    @{ok=$true; result='tpv2-idle'} | ConvertTo-Json -Compress
    return
  }
  $script:stage='navigation'
  for($i=0;$i -lt 2;$i++) {
    try { $null=Sidebar (Sale) 'Cliente'; break } catch { Go-Page 'previous' }
  }
  $root=Sale
  $null=Sidebar $root 'Cliente'
  if(!$sameAccount){
    foreach($d in ([string]$Table).ToCharArray()) {
      $root=Sale
      if((Table-Number $root) -ne ''){throw 'table changed'}
      $digit=Find-Node $root {param($c) $c.Name -ceq ([string]$d) -and $c.BoundingRectangle.X -ge 500 -and $c.BoundingRectangle.X -lt 690 -and $c.BoundingRectangle.Y -lt 303}
      Click-Control $root $digit
    }
    $root=Sale
    if((Table-Number $root) -ne '' -or (Box $root 502 5 313 25).Current.Name.Trim() -ne [string]$Table){throw 'number changed'}
    Click-Control $root (Sidebar $root 'Mesa')
    $root=Sale
    if((Table-Number $root) -ne [string]$Table){throw 'wrong table'}
  }
  $root=Sale
  if((Table-Number $root) -ne [string]$Table){throw 'wrong table'}
  $known=Customer-State $root
  if($known -ne 'Cliente: 0' -and $known -ne $wanted){throw 'different customer'}
  if($known -ne $wanted) {
    $script:stage='customer'
    if($ByCode) {
      foreach($number in ([string]$CustomerCode).ToCharArray()) {
        $root=Sale
        if((Table-Number $root) -ne [string]$Table -or (Customer-State $root) -ne 'Cliente: 0'){throw 'account changed'}
        $digit=Find-Node $root {param($c) $c.Name -ceq ([string]$number) -and $c.BoundingRectangle.X -ge 500 -and $c.BoundingRectangle.X -lt 690 -and $c.BoundingRectangle.Y -lt 303}
        Click-Control $root $digit
      }
      $root=Sale
      if((Box $root 502 5 313 25).Current.Name.Trim() -ne [string]$CustomerCode -or
          (Table-Number $root) -ne [string]$Table -or (Customer-State $root) -ne 'Cliente: 0'){throw 'customer number changed'}
      Click-Control $root (Sidebar $root 'Cliente')
    } else {
      Click-Control $root (Sidebar $root 'Cliente')
      $customer=Front
      if($customer.Current.Name.Trim() -ne 'CLIENTES HABITUALES'){throw 'customer dialog'}
      $card=Find-Node $customer {param($c) $c.Name.Trim() -ceq $CustomerName}
      Click-Control $customer $card
    }
    Start-Sleep -Milliseconds 650
    $state=Front
    $approvedPrices=@(Read-ApprovedPriceNotices)
    $accepted=@()
    # BDP can show balance and pricing notices consecutively. Never acknowledge
    # a duplicate, a choice, or a dialog outside this table/customer selection.
    for($i=0;!$Tpv2 -and $i -lt 3;$i++) {
      if($state.Current.Name.Trim() -notlike '*A T E N C I ? N*'){break}
      $scope=[Windows.Automation.TreeScope]::Descendants
      $condition=[Windows.Automation.Condition]::TrueCondition
      $nodes=@($state.FindAll($scope,$condition) | Where-Object {!$_.Current.IsOffscreen})
      $balancePattern=Pending-Balance-Pattern $CustomerName
      $noticeNodes=@($nodes | Where-Object {
        $_.Current.Name.Trim() -match $balancePattern -or
          (Is-ApprovedPriceNotice ($_.Current.Name.Trim()) $approvedPrices)
      })
      if($noticeNodes.Count -ne 1){break}
      $message=$noticeNodes[0].Current.Name.Trim()
      if($accepted -ccontains $message){break}
      if($message -notmatch $balancePattern) {
        # The price dialog may have only the one enabled acknowledgement;
        # any additional visible button, input, or choice blocks automation.
        $extra=@($nodes | Where-Object {
          $c=$_.Current
          ($c.ControlType.ProgrammaticName -match '\.(Button|Edit|ComboBox|CheckBox|RadioButton|List|Spinner)$' -and
             $c.Name -cne 'Aceptar') -or
          ($c.Name.Trim() -match '^(S[\u00EDi]|No|Cancelar|Aplicar|Cambiar|Elegir|Continuar|Guardar)$')
        })
        if($extra.Count -ne 0){break}
      }
      $sales=@($ae::RootElement.FindAll($scope,$condition) | Where-Object {
        $_.Current.ProcessId -eq $script:PosId -and $_.Current.Name.Trim() -like 'Tpv T*ctil'
      })
      if($sales.Count -ne 1 -or (Table-Number $sales[0]) -ne [string]$Table){throw 'table behind notice'}
      $ack=Find-Node $state {param($c) $c.Name -ceq 'Aceptar' -and $c.IsEnabled}
      Click-Control $state $ack
      $accepted+=@($message)
      Start-Sleep -Milliseconds 350
      $state=Front
    }
    if($state.Current.Name.Trim() -notlike 'Tpv T*ctil'){
      # All other dialogs remain for the operator.
      $script:pendingDialog=$true
      $until=[DateTime]::UtcNow.AddSeconds(25)
      do {
        Start-Sleep -Milliseconds 350
        $state=Front
      } while($state.Current.Name.Trim() -notlike 'Tpv T*ctil' -and [DateTime]::UtcNow -lt $until)
    }
  }
  $root=Sale
  if((Table-Number $root) -ne [string]$Table -or (Customer-State $root) -ne $wanted){throw 'customer not verified'}
  $script:pendingDialog=$false
  $script:stage='note'
  function Notes-Control($pos) {
    if(!$Tpv2){return (Sidebar $pos 'Notas')}
    Find-Node $pos {param($c) $c.Name.Trim() -match '^Notas(?:[ .]+Comand\.?)?$' -and $c.BoundingRectangle.X -ge 825 -and $c.BoundingRectangle.Y -lt 649}
  }
  $notePages=0
  if($Tpv2){
    for($i=0;$i -le 2;$i++){
      $root=Sale
      if((Table-Number $root) -ne [string]$Table -or (Customer-State $root) -ne $wanted){throw 'account changed'}
      try{$null=Notes-Control $root;break}catch{if($i -eq 2){throw 'Notes not on expected pages'}}
      Go-Page 'next'
      $notePages++
    }
  }else{
    Go-Page 'next'
    Go-Page 'next'
    $notePages=2
  }
  $root=Sale
  if((Table-Number $root) -ne [string]$Table -or (Customer-State $root) -ne $wanted){throw 'account changed'}
  Click-Control $root (Notes-Control $root)
  $note=Front
  if($note.Current.Name.Trim() -ne 'COMENTARIOS CABECERA'){throw 'note dialog'}
  function First-Note($n) {
    $label=Find-Node $n {param($c) $c.Name -ceq '1 - Comentario'}
    $range=$label.Current.BoundingRectangle
    Find-Node $n {param($c) $c.ClassName -like 'WindowsForms10.EDIT.*' -and $c.BoundingRectangle.X -gt $range.Right -and [Math]::Abs($c.BoundingRectangle.Y-$range.Y) -le 6}
  }
  $old=First-Note $note
  if($old.Current.Name.Trim() -notmatch '^(?:[1-9]|[1-3][0-9]|40)?$'){
    Click-Control $note (Confirm-Label $note 'Cancelar')
    throw 'Existing non-pager header note'
  }
  Click-Control $note $old
  if((Front).Current.NativeWindowHandle -ne $note.Current.NativeWindowHandle -or [Windows.Automation.AutomationElement]::FocusedElement.Current.NativeWindowHandle -ne $old.Current.NativeWindowHandle){throw 'wrong note field'}
  $value=if($Pager -eq 0){''}else{[string]$Pager}
  [Windows.Forms.SendKeys]::SendWait('^a{BACKSPACE}'+$value)
  if((First-Note $note).Current.Name.Trim() -ne $value){throw 'note not entered'}
  Click-Control $note (Confirm-Label $note 'Aceptar')
  $root=Sale
  if((Table-Number $root) -ne [string]$Table -or (Customer-State $root) -ne $wanted){throw 'account after note'}
  Click-Control $root (Notes-Control $root)
  $note=Front
  if($note.Current.Name.Trim() -ne 'COMENTARIOS CABECERA' -or (First-Note $note).Current.Name.Trim() -ne $value){throw 'note not stored'}
  Click-Control $note (Confirm-Label $note 'Cancelar')
  for($i=0;$i -lt $notePages;$i++){Go-Page 'previous'}
  $root=Sale
  if((Table-Number $root) -ne [string]$Table -or (Customer-State $root) -ne $wanted){throw 'account on return'}
  @{ok=$true; result='ready'; table=$Table; pager=$Pager; code=$CustomerCode} | ConvertTo-Json -Compress
}
$mutex=New-Object Threading.Mutex($false,'Local\MarbellaHabitualDesktop')
$held=$false
try {
  $held=$mutex.WaitOne(0)
  if(!$held){throw 'already in use'}
  Prepare
} catch {
  # Only controlled error tokens, never customer names or text from BDP.
  $code=if($script:pendingDialog){'confirm-bdp'}elseif($script:stage -eq 'idle'){'not-idle'}else{$script:stage}
  @{ok=$false;result=$code} | ConvertTo-Json -Compress
} finally {
  if($held){$mutex.ReleaseMutex()}
  $mutex.Dispose()
}
