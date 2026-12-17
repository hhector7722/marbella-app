package main

import (
 "bytes"
 "context"
 "encoding/json"
 "errors"
 "image/png"
 "io"
 "net"
 "os"
 "path/filepath"
 "regexp"
 "strings"
 "syscall"
 "time"

 "go.mau.fi/whatsmeow"
 waProto "go.mau.fi/whatsmeow/binary/proto"
 "go.mau.fi/whatsmeow/types"
 "google.golang.org/protobuf/proto"
)

const supplierSocket="/var/lib/whatsapp-bridge/order-supplier.sock"
const supplierLedger="/var/lib/whatsapp-bridge/order-supplier-attempts"
const supplierCaption="Adjunto pedido.\n\nRecordad enviar el albarán a marbellaremote@gmail.com.\n\nGracias."
const supplierMaxPNG=2*1024*1024
var supplierUUID=regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
var supplierID=regexp.MustCompile("^[A-Za-z0-9-]{1,64}$")
var supplierPhone=regexp.MustCompile("^\\+[1-9][0-9]{7,14}$")
type supplierRequest struct{
 ID string `json:"id"`
 SupplierID string `json:"supplier_id"`
 Recipient string `json:"recipient"`
 PNG []byte `json:"png"`
}
type supplierResult struct{
 Status string `json:"status"`
 MessageID string `json:"messageId,omitempty"`
}

func supplierAllowed(j supplierRequest,allowed map[string]string)bool{
 return supplierUUID.MatchString(j.ID)&&supplierID.MatchString(j.SupplierID)&&supplierPhone.MatchString(j.Recipient)&&allowed[j.SupplierID]==j.Recipient
}

func supplierSafeOwned(m os.FileInfo)bool {
 st, ok:=m.Sys().(*syscall.Stat_t)
 return ok && st.Uid==uint32(os.Getuid()) && m.Mode().Perm()&0077==0
}

func supplierLoadPins() (map[string]string,error){
 path:=os.Getenv("MARBELLA_ORDER_SUPPLIER_ALLOWLIST_FILE")
 if !filepath.IsAbs(path){return nil,errors.New("supplier pins path invalid")}
 m,e:=os.Lstat(path)
 if e!=nil||!m.Mode().IsRegular()||!supplierSafeOwned(m)||m.Size()<2||m.Size()>64000{
  return nil,errors.New("supplier pins unreadable or unsafe")
 }
 raw,e:=os.ReadFile(path);if e!=nil{return nil,e}
 var allowed map[string]string
 if json.Unmarshal(raw,&allowed)!=nil||len(allowed)==0{return nil,errors.New("supplier pins empty")}
 for id,phone:=range allowed{if !supplierID.MatchString(id)||!supplierPhone.MatchString(phone){return nil,errors.New("supplier pin malformed")}}
 return allowed,nil
}

// Durable, exclusive once-only marker made before any potentially ambiguous SendMessage.
// Fail closed after a crash or loss of the acknowledgement. Do not retry the same ID.
func supplierReserve(dir,id string) error{
 if !supplierUUID.MatchString(id){return errors.New("invalid id")}
 f,e:=os.OpenFile(filepath.Join(dir,id),os.O_CREATE|os.O_EXCL|os.O_WRONLY,0600)
 if e!=nil{return e}
 e=f.Sync();closeErr:=f.Close()
 if e!=nil{return e};if closeErr!=nil{return closeErr}
 d,e:=os.Open(dir);if e!=nil{return e};defer d.Close()
 return d.Sync()
}

func serveSupplierOrders(client *whatsmeow.Client) error{
 if os.Getenv("MARBELLA_ORDER_SUPPLIER_DISPATCH")!="1" {return errors.New("supplier socket disabled")}
 allowed,e:=supplierLoadPins();if e!=nil{return e}
 if e=os.MkdirAll(supplierLedger,0700);e!=nil{return e}
 if m,e:=os.Lstat(supplierLedger);e!=nil||!m.IsDir()||!supplierSafeOwned(m){return errors.New("supplier ledger unsafe")}
 if m,e:=os.Lstat(supplierSocket);e==nil{
  if m.Mode()&os.ModeSocket==0||!supplierSafeOwned(m){return errors.New("supplier socket path unsafe")}
  c,err:=net.DialTimeout("unix",supplierSocket,time.Second)
  if err==nil{c.Close();return errors.New("supplier socket already listening")}
  if !errors.Is(err,syscall.ECONNREFUSED){return err}
  if e=os.Remove(supplierSocket);e!=nil{return e}
 }else if !os.IsNotExist(e){return e}
 l,e:=net.Listen("unix",supplierSocket);if e!=nil{return e}
 if e=os.Chmod(supplierSocket,0600);e!=nil{_ = l.Close();return e}
 go func(){
  for {
   c,e:=l.Accept();if e!=nil{return}
   serveSupplierConn(client,c,allowed)
  }
 }()
 return nil
}

func serveSupplierConn(client *whatsmeow.Client,c net.Conn,allowed map[string]string){
 defer c.Close()
 _=c.SetDeadline(time.Now().Add(34*time.Second))
 reply:=func(r supplierResult){ _=json.NewEncoder(c).Encode(r) }
 var q supplierRequest
 dec:=json.NewDecoder(io.LimitReader(c,3*1024*1024))
 dec.DisallowUnknownFields()
 if dec.Decode(&q)!=nil || dec.Decode(new(any))!=io.EOF || !supplierUUID.MatchString(q.ID) || len(q.PNG)<32 || len(q.PNG)>supplierMaxPNG{
  reply(supplierResult{Status:"invalid"});return
 }
 if !supplierAllowed(q,allowed){reply(supplierResult{Status:"not_allowlisted"});return}
 conf,e:=png.DecodeConfig(bytes.NewReader(q.PNG))
 if e!=nil||conf.Width!=850||conf.Height<200||conf.Height>6700{
  reply(supplierResult{Status:"invalid"});return
 }
 if !client.IsConnected()||client.Store.ID==nil||client.Store.ID.ToNonAD().User==strings.TrimPrefix(q.Recipient,"+"){
  reply(supplierResult{Status:"offline"});return
 }
 ctx,cancel:=context.WithTimeout(context.Background(),30*time.Second);defer cancel()
 up,e:=client.Upload(ctx,q.PNG,whatsmeow.MediaImage)
 if e!=nil{reply(supplierResult{Status:"upload_failed"});return}
 if e=supplierReserve(supplierLedger,q.ID);e!=nil{
  reply(supplierResult{Status:"uncertain"});return
 }
 to:=types.NewJID(strings.TrimPrefix(q.Recipient,"+"),types.DefaultUserServer)
 messageID:=types.MessageID(strings.ToUpper(strings.ReplaceAll(q.ID,"-","")))
 ack,e:=client.SendMessage(ctx,to,&waProto.Message{ImageMessage:&waProto.ImageMessage{
  Caption:proto.String(supplierCaption), Mimetype:proto.String("image/png"),
  URL:&up.URL, DirectPath:&up.DirectPath, MediaKey:up.MediaKey, FileEncSHA256:up.FileEncSHA256,
  FileSHA256:up.FileSHA256,FileLength:&up.FileLength,
 }},whatsmeow.SendRequestExtra{ID:messageID,Timeout:15*time.Second})
 if e!=nil||ack.ID!=messageID{reply(supplierResult{Status:"uncertain"});return}
 reply(supplierResult{Status:"sent",MessageID:ack.ID})
}
