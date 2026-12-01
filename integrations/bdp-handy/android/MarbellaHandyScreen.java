// Read-only BDP hierarchy reader. Uses Android's existing UiAutomation shell
// wrapper and native XML dumper; no input, storage or network permissions added.
// Run under adb shell app_process, only on the dedicated Handy.
import java.io.File;
import java.io.FileInputStream;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;

public final class MarbellaHandyScreen {
  public static void main(String[] args) throws Exception {
    if(args.length!=2) throw new IllegalArgumentException("Expected screen width and height");
    final int width=Integer.parseInt(args[0]), height=Integer.parseInt(args[1]);
    if(width<100||height<100||width>6000||height>6000)throw new IllegalArgumentException("Screen size");
    Class<?> wrapperType=Class.forName("com.android.uiautomator.core.UiAutomationShellWrapper");
    Object wrapper=wrapperType.getConstructor().newInstance();
    File file=new File("/data/local/tmp/marbella-handy-fast-ui.xml");
    try {
      wrapperType.getMethod("connect").invoke(wrapper);
      wrapperType.getMethod("setCompressedLayoutHierarchy",boolean.class).invoke(wrapper,false);
      Object automation=wrapperType.getMethod("getUiAutomation").invoke(wrapper);
      Class<?> automationType=Class.forName("android.app.UiAutomation");
      automationType.getMethod("waitForIdle",long.class,long.class).invoke(automation,200L,3500L);
      Object root=automationType.getMethod("getRootInActiveWindow").invoke(automation);
      if(root==null)throw new IllegalStateException("No active root");
      Class<?> node=Class.forName("android.view.accessibility.AccessibilityNodeInfo");
      Object pkg=node.getMethod("getPackageName").invoke(root);
      if(!"ibernyx.bdp.androidhandy".equals(String.valueOf(pkg)))throw new IllegalStateException("Not Handy");
      Class<?> dumper=Class.forName("com.android.uiautomator.core.AccessibilityNodeInfoDumper");
      if(file.exists()&&!file.delete())throw new IllegalStateException("Stale dump");
      dumper.getMethod("dumpWindowToFile",node,File.class,int.class,int.class,int.class).invoke(null,root,file,0,width,height);
      if(!file.isFile()||file.length()<100||file.length()>4194304)throw new IllegalStateException("Invalid dump");
      try(FileInputStream in=new FileInputStream(file)) {
        byte[] buffer=new byte[8192];int count;
        while((count=in.read(buffer))!=-1) System.out.write(buffer,0,count);
        System.out.flush();
      }
    } finally {
      file.delete();
      wrapperType.getMethod("disconnect").invoke(wrapper);
    }
    System.exit(0);
  }
}
