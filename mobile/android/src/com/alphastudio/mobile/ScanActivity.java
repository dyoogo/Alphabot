package com.alphastudio.mobile;
import android.app.Activity;
import android.content.Intent;
import android.hardware.Camera;
import android.os.Bundle;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.graphics.Color;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.BarcodeFormat;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import java.util.Collections;
import java.util.EnumMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Camera frames stay on-device; only the decoded pairing URL reaches the WebView. */
@SuppressWarnings("deprecation")
public class ScanActivity extends Activity implements SurfaceHolder.Callback {
 private Camera camera;private SurfaceView surface;private TextView label;private volatile boolean decoding=false,done=false;private long lastFrame=0;private final ExecutorService worker=Executors.newSingleThreadExecutor();
 @Override public void onCreate(Bundle state){super.onCreate(state);LinearLayout layout=new LinearLayout(this);layout.setOrientation(LinearLayout.VERTICAL);layout.setBackgroundColor(Color.BLACK);label=new TextView(this);label.setText("Aponte para o QR code no Alpha Studio do PC. A leitura acontece neste celular.");label.setTextColor(Color.WHITE);label.setPadding(24,28,24,28);layout.addView(label);surface=new SurfaceView(this);surface.getHolder().addCallback(this);layout.addView(surface,new LinearLayout.LayoutParams(-1,0,1));setContentView(layout);}
 @Override public void surfaceCreated(SurfaceHolder holder){try{camera=Camera.open();Camera.Parameters parameters=camera.getParameters();Camera.Size choice=null;for(Camera.Size size:parameters.getSupportedPreviewSizes())if(size.width<=1280&&(choice==null||size.width>choice.width))choice=size;if(choice!=null)parameters.setPreviewSize(choice.width,choice.height);if(parameters.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))parameters.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);camera.setParameters(parameters);camera.setDisplayOrientation(90);camera.setPreviewDisplay(holder);camera.setPreviewCallback((bytes,source)->{if(decoding||done||worker.isShutdown()||System.currentTimeMillis()-lastFrame<500)return;lastFrame=System.currentTimeMillis();decoding=true;Camera.Size size=source.getParameters().getPreviewSize();byte[] frame=bytes.clone();worker.execute(()->decode(frame,size.width,size.height));});camera.startPreview();}catch(Exception e){label.setText("Não foi possível abrir a câmera. Volte e use Conexão → Colar link de pareamento.");release();}}
 private void decode(byte[] frame,int width,int height){try{Map<DecodeHintType,Object> hints=new EnumMap<>(DecodeHintType.class);hints.put(DecodeHintType.POSSIBLE_FORMATS,Collections.singletonList(BarcodeFormat.QR_CODE));hints.put(DecodeHintType.TRY_HARDER,Boolean.TRUE);MultiFormatReader reader=new MultiFormatReader();String text=reader.decode(new BinaryBitmap(new HybridBinarizer(new PlanarYUVLuminanceSource(frame,width,height,0,0,width,height,false))),hints).getText();if(!done){done=true;runOnUiThread(()->{setResult(RESULT_OK,new Intent().putExtra("qr",text));finish();});}}catch(Exception ignored){}finally{decoding=false;}}
 private void release(){if(camera!=null){camera.setPreviewCallback(null);camera.stopPreview();camera.release();camera=null;}}
 @Override public void surfaceChanged(SurfaceHolder holder,int format,int width,int height){}
 @Override public void surfaceDestroyed(SurfaceHolder holder){release();}
 @Override protected void onResume(){super.onResume();done=false;if(surface.getHolder().getSurface().isValid()&&camera==null)surfaceCreated(surface.getHolder());}
 @Override protected void onPause(){done=true;release();super.onPause();}
 @Override protected void onDestroy(){worker.shutdownNow();super.onDestroy();}
}
