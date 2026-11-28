package com.alphastudio.mobile;

import android.app.Activity;
import android.app.AlertDialog;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

/** Foreground-only PCM capture. No file storage, background service or JS bridge. */
final class AudioComposer {
 interface Result { void ready(String text); }
 private final Activity activity;
 private final Handler ui=new Handler(Looper.getMainLooper());
 private volatile boolean cancelled=false,recording=false;
 private volatile HttpsURLConnection connection;
 private AlertDialog dialog;
 private final String origin,botId,cookie;
 private final Result callback;
 AudioComposer(Activity a,String host,String bot,Result result){activity=a;origin=host;botId=bot;callback=result;cookie=CookieManager.getInstance().getCookie(host);}
 void start(){
  TextView label=new TextView(activity);label.setPadding(28,24,28,24);label.setText("Gravando… até 90 segundos. O áudio será transcrito no seu PC.");
  dialog=new AlertDialog.Builder(activity).setTitle("Mensagem de voz").setView(label).setPositiveButton("Transcrever",(d,w)->recording=false).setNegativeButton("Cancelar",(d,w)->cancel()).setOnCancelListener(d->cancel()).create();
  recording=true;dialog.show();
  new Thread(()->capture(label),"AlphaAudioCapture").start();
 }
 private void capture(TextView label){
  AudioRecord mic=null;
  try{
   int minimum=AudioRecord.getMinBufferSize(16000,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT);
   if(minimum<=0)throw new Exception("Microfone incompatível.");
   mic=new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,16000,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT,Math.max(8192,minimum*2));
   if(mic.getState()!=AudioRecord.STATE_INITIALIZED)throw new Exception("Microfone indisponível.");
   ByteArrayOutputStream pcm=new ByteArrayOutputStream();byte[] block=new byte[4096];mic.startRecording();
   while(recording&&!cancelled&&pcm.size()<2880000){int count=mic.read(block,0,Math.min(block.length,2880000-pcm.size()));if(count<=0)throw new Exception("Falha ao gravar.");pcm.write(block,0,count);final int seconds=pcm.size()/32000;ui.post(()->{if(!cancelled)label.setText("Gravando · "+seconds+" / 90 s\nToque em Transcrever quando terminar.");});}
   mic.stop();mic.release();mic=null;recording=false;
   if(cancelled)return;if(pcm.size()<3200)throw new Exception("Gravação muito curta.");
   byte[] raw=pcm.toByteArray();ByteBuffer wav=ByteBuffer.allocate(44+raw.length).order(ByteOrder.LITTLE_ENDIAN);
   wav.put(new byte[]{82,73,70,70}).putInt(36+raw.length).put(new byte[]{87,65,86,69,102,109,116,32}).putInt(16).putShort((short)1).putShort((short)1).putInt(16000).putInt(32000).putShort((short)2).putShort((short)16).put(new byte[]{100,97,116,97}).putInt(raw.length).put(raw);
   ui.post(()->{if(cancelled)return;if(dialog!=null)dialog.dismiss();dialog=new AlertDialog.Builder(activity).setTitle("Transcrevendo no PC…").setMessage("A gravação é temporária. Você revisará o texto antes de enviar.").setNegativeButton("Cancelar",(d,w)->cancel()).setOnCancelListener(d->cancel()).show();});
   transcribe(wav.array());
  }catch(Exception e){fail("Não foi possível gravar ou transcrever. Confira a permissão do microfone, a conexão e o Alpha Studio no PC.");}
  finally{if(mic!=null){try{mic.stop();}catch(Exception ignored){}mic.release();}}
 }
 private void transcribe(byte[] wav)throws Exception{
  PairingAddress.origin(origin);
  HttpsURLConnection request=(HttpsURLConnection)new URL(origin+"/audio").openConnection();connection=request;
  try{
   request.setInstanceFollowRedirects(false);request.setConnectTimeout(15000);request.setReadTimeout(180000);request.setRequestMethod("POST");request.setDoOutput(true);request.setFixedLengthStreamingMode(wav.length);
   request.setRequestProperty("Content-Type","audio/wav");request.setRequestProperty("Origin",origin);request.setRequestProperty("X-Alpha-Bot",botId);request.setRequestProperty("X-Alpha-Request",UUID.randomUUID().toString());if(cookie!=null)request.setRequestProperty("Cookie",cookie);
   if(cancelled)return;try(java.io.OutputStream stream=request.getOutputStream()){stream.write(wav);}
   if(request.getResponseCode()!=200)throw new Exception("PC refused audio");
   ByteArrayOutputStream response=new ByteArrayOutputStream();try(InputStream input=request.getInputStream()){byte[] block=new byte[4096];int count;while((count=input.read(block))!=-1){if(cancelled)return;if(response.size()+count>64000)throw new Exception("Response limit");response.write(block,0,count);}}
   String text=new JSONObject(response.toString("UTF-8")).getString("transcript");if(text.trim().isEmpty()||text.length()>12000)throw new Exception("Invalid transcript");
   ui.post(()->{if(cancelled||activity.isFinishing())return;if(dialog!=null)dialog.dismiss();callback.ready(text);});
  }finally{request.disconnect();connection=null;}
 }
 private void fail(String message){ui.post(()->{if(cancelled||activity.isFinishing())return;if(dialog!=null)dialog.dismiss();new AlertDialog.Builder(activity).setTitle("Áudio não enviado").setMessage(message).setPositiveButton("Fechar",null).show();});}
 void cancel(){cancelled=true;recording=false;HttpsURLConnection current=connection;if(current!=null)new Thread(current::disconnect,"AlphaAudioCancel").start();if(dialog!=null)dialog.dismiss();}
}
