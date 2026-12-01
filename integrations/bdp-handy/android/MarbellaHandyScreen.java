// Read-only BDP hierarchy reader. Uses Android's existing UiAutomation shell
// wrapper and native XML dumper; no input, storage or network permissions added.
// One isolated mailbox per active job, under /data/local/tmp with mode 0700.
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;

public final class MarbellaHandyScreen {
  static byte[] read(File file,int limit) throws Exception {
    if(!file.isFile()||file.length()>limit)throw new IllegalStateException("Invalid file");
    byte[] data=new byte[(int)file.length()];
    try(FileInputStream in=new FileInputStream(file)){
      int pos=0,n;
      while(pos<data.length&&(n=in.read(data,pos,data.length-pos))>0)pos+=n;
      if(pos!=data.length)throw new IllegalStateException("Short read");
    }
    return data;
  }
  static void write(File file,String value)throws Exception{
    try(FileOutputStream out=new FileOutputStream(file)){out.write(value.getBytes(StandardCharsets.UTF_8));}
  }
  static void dump(Object automation,Class<?> automationType,File file,int width,int height,long idle)throws Exception{
    automationType.getMethod("waitForIdle",long.class,long.class).invoke(automation,idle,3500L);
    Object root=automationType.getMethod("getRootInActiveWindow").invoke(automation);
    if(root==null)throw new IllegalStateException("No active root");
    Class<?> node=Class.forName("android.view.accessibility.AccessibilityNodeInfo");
    Object pkg=node.getMethod("getPackageName").invoke(root);
    if(!"ibernyx.bdp.androidhandy".equals(String.valueOf(pkg)))throw new IllegalStateException("Not Handy");
    Class<?> dumper=Class.forName("com.android.uiautomator.core.AccessibilityNodeInfoDumper");
    if(file.exists()&&!file.delete())throw new IllegalStateException("Stale dump");
    dumper.getMethod("dumpWindowToFile",node,File.class,int.class,int.class,int.class).invoke(null,root,file,0,width,height);
    if(!file.isFile()||file.length()<100||file.length()>4194304)throw new IllegalStateException("Invalid dump");
  }
  public static void main(String[] args) throws Exception {
    if(args.length!=2&&args.length!=3)throw new IllegalArgumentException("Expected screen size and optional session");
    final int width=Integer.parseInt(args[0]),height=Integer.parseInt(args[1]);
    if(width<100||height<100||width>6000||height>6000)throw new IllegalArgumentException("Screen size");
    File dir=args.length==3?new File(args[2]):null;
    if(dir!=null&&(!dir.getPath().matches("/data/local/tmp/marbella-handy-ui-[a-f0-9]{24}")||!dir.isDirectory()))throw new IllegalArgumentException("Invalid session");
    Class<?> wrapperType=Class.forName("com.android.uiautomator.core.UiAutomationShellWrapper");
    Object wrapper=wrapperType.getConstructor().newInstance();
    File file=dir==null?new File("/data/local/tmp/marbella-handy-fast-ui.xml"):new File(dir,"snapshot.tmp");
    boolean connected=false;
    try{
      wrapperType.getMethod("connect").invoke(wrapper);connected=true;
      wrapperType.getMethod("setCompressedLayoutHierarchy",boolean.class).invoke(wrapper,false);
      Object automation=wrapperType.getMethod("getUiAutomation").invoke(wrapper);
      Class<?> automationType=Class.forName("android.app.UiAutomation");
      if(dir==null){
        dump(automation,automationType,file,width,height,200L);
        System.out.write(read(file,4194304));System.out.flush();
      }else{
        write(new File(dir,"ready"),"ready");
        long deadline=System.nanoTime()+20000000000L;
        while(System.nanoTime()<deadline&&dir.isDirectory()&&!new File(dir,"stop").exists()){
          File request=new File(dir,"request");
          if(!request.isFile()){Thread.sleep(20);continue;}
          String id=new String(read(request,64),StandardCharsets.US_ASCII).trim();
          if(!request.delete()||!id.matches("[a-f0-9]{16}"))throw new IllegalStateException("Invalid request");
          File result=new File(dir,id+".xml");
          dump(automation,automationType,file,width,height,180L);
          if(result.exists()||!file.renameTo(result))throw new IllegalStateException("Result publish failed");
          deadline=System.nanoTime()+20000000000L;
        }
      }
    }finally{
      file.delete();
      if(connected)wrapperType.getMethod("disconnect").invoke(wrapper);
      if(dir!=null&&dir.isDirectory())write(new File(dir,"closed"),"closed");
    }
    System.exit(0);
  }
}
