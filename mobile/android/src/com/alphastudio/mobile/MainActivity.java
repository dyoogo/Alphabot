package com.alphastudio.mobile;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.net.http.SslError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.app.AlertDialog;
import org.json.JSONObject;

/** Dedicated Android client; no JavaScript bridge or filesystem permissions. */
@SuppressWarnings("deprecation")
public class MainActivity extends Activity {
 private WebView web;
 private TextView status;
 private String origin="";
 private AudioComposer audio;
 private static final int SCAN=20,CAMERA=21,MICROPHONE=22;
 @Override public void onCreate(Bundle state){
  super.onCreate(state);getWindow().setStatusBarColor(Color.rgb(26,28,43));getWindow().setNavigationBarColor(Color.rgb(18,20,30));
  LinearLayout root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setOnApplyWindowInsetsListener((view,insets)->{view.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());return insets.consumeSystemWindowInsets();});root.setBackgroundColor(Color.rgb(18,20,30));
  LinearLayout bar=new LinearLayout(this);bar.setPadding(14,8,14,8);TextView title=new TextView(this);title.setText("Alpha Studio");title.setTextColor(Color.WHITE);title.setTextSize(19);bar.addView(title,new LinearLayout.LayoutParams(0,-2,1));
  Button scan=new Button(this);scan.setText("Ler QR");scan.setContentDescription("Ler QR code exibido no computador");scan.setOnClickListener(v->scan());bar.addView(scan);
  Button voice=new Button(this);voice.setText("Áudio");voice.setContentDescription("Gravar áudio para transcrever no PC");voice.setOnClickListener(v->voice());bar.addView(voice);
  Button menu=new Button(this);menu.setText("Conexão");menu.setOnClickListener(v->new AlertDialog.Builder(this).setTitle("Sua conexão com o PC").setItems(new String[]{"Ler QR code","Colar link de pareamento","Desconectar","Avisos de código aberto"},(dialog,index)->{if(index==0)scan();if(index==1)paste();if(index==2)disconnect();if(index==3)new AlertDialog.Builder(this).setTitle("Código aberto").setMessage("Alpha Studio Mobile preview. ZXing Core 3.5.3, Apache License 2.0. Avisos completos incluídos em assets/THIRD_PARTY_NOTICES.txt no APK. Microfone apenas para gravação solicitada por você; sem chamadas.").setPositiveButton("Fechar",null).show();}).show());bar.addView(menu);root.addView(bar);
  status=new TextView(this);status.setText("No PC: Conectar celular → criar QR. Mantenha o PC ligado e online.");status.setTextColor(Color.rgb(202,192,231));status.setPadding(18,10,18,10);root.addView(status);
  web=new WebView(this);WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(false);settings.setCacheMode(WebSettings.LOAD_NO_CACHE);settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setGeolocationEnabled(false);settings.setSafeBrowsingEnabled(true);settings.setSupportMultipleWindows(false);settings.setMediaPlaybackRequiresUserGesture(true);CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return !sameOrigin(request.getUrl());}
   @Override public void onReceivedSslError(WebView view,SslErrorHandler handler,SslError error){handler.cancel();status.setText("Certificado HTTPS inválido. Conexão bloqueada.");}
   @Override public void onPageFinished(WebView view,String url){if(sameOrigin(Uri.parse(url)))status.setText("PC selecionado: "+Uri.parse(url).getHost()+". Veja o estado da conexão abaixo.");CookieManager.getInstance().flush();}
   @Override public void onReceivedError(WebView view,WebResourceRequest req,android.webkit.WebResourceError error){if(req.isForMainFrame())status.setText("Sem conexão com o PC. Confira a internet e se o Alpha Studio está aberto.");}
  });root.addView(web,new LinearLayout.LayoutParams(-1,0,1));setContentView(root);
  String saved=getPreferences(MODE_PRIVATE).getString("origin","");if(validOrigin(saved)){origin=saved;web.loadUrl(saved+"/");}
 }
 private boolean validOrigin(String value){try{PairingAddress.origin(value);return true;}catch(Exception e){return false;}}
 private boolean sameOrigin(Uri uri){if(origin.isEmpty())return false;Uri expected=Uri.parse(origin);return "https".equals(uri.getScheme())&&expected.getHost().equals(uri.getHost())&&(uri.getPort()==-1||uri.getPort()==443)&&uri.getUserInfo()==null;}
 private void connect(String text){try{PairingAddress address=PairingAddress.parse(text);origin=address.origin;getPreferences(MODE_PRIVATE).edit().putString("origin",origin).apply();web.loadUrl(address.url);status.setText("Pareando com seu PC…");}catch(Exception e){new AlertDialog.Builder(this).setTitle("QR inválido").setMessage("Use o QR de pareamento gerado no Alpha Studio do seu computador. O link deve usar HTTPS.").setPositiveButton("Fechar",null).show();}}
 private void scan(){if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{Manifest.permission.CAMERA},CAMERA);return;}startActivityForResult(new Intent(this,ScanActivity.class),SCAN);}
 @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){super.onRequestPermissionsResult(request,permissions,results);if(request==CAMERA&&results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)scan();else if(request==CAMERA)paste();if(request==MICROPHONE&&results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)voice();}
 private void voice(){
  if(!sameOrigin(Uri.parse(web.getUrl()==null?"":web.getUrl())))return;
  if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},MICROPHONE);return;}
  final String host=origin;
  web.evaluateJavascript("(()=>{const b=document.getElementById('bots');return {botId:b?b.value:'',canSend:typeof state!=='undefined'&&Boolean(state&&state.canSend)}})()",value->{
   try{JSONObject selection=new JSONObject(value);String bot=selection.getString("botId");if(!host.equals(origin)||bot.isEmpty()||!selection.getBoolean("canSend"))throw new Exception();if(audio!=null)audio.cancel();audio=new AudioComposer(this,host,bot,text->reviewAudio(host,bot,text));audio.start();}
   catch(Exception e){new AlertDialog.Builder(this).setTitle("Selecione um agente").setMessage("Pareie com permissão de envio e abra a conversa que receberá o áudio.").setPositiveButton("Fechar",null).show();}
  });
 }
 private void reviewAudio(String host,String bot,String text){
  if(!host.equals(origin)||!sameOrigin(Uri.parse(web.getUrl()==null?"":web.getUrl())))return;
  EditText review=new EditText(this);review.setText(text);review.setMinLines(3);review.setMaxLines(10);review.setContentDescription("Revisar transcrição");
  AlertDialog preview=new AlertDialog.Builder(this).setTitle("Revisar transcrição").setMessage("Confira nomes e números. O áudio será descartado; apenas o texto revisado será enviado.").setView(review).setNegativeButton("Descartar",null).setPositiveButton("Usar na mensagem",null).create();
  preview.setOnShowListener(shown->preview.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(button->{
   if(!host.equals(origin)||!sameOrigin(Uri.parse(web.getUrl()==null?"":web.getUrl())))return;
   String edited=review.getText().toString().trim();if(edited.isEmpty()||edited.length()>12000)return;
   web.evaluateJavascript("(()=>{const b=document.getElementById('bots'),t=document.getElementById('text');if(!b||!t||b.value!=="+JSONObject.quote(bot)+"||t.value.trim())return false;t.value="+JSONObject.quote(edited)+";t.focus();t.dispatchEvent(new Event('input',{bubbles:true}));return true})()",ok->{if("true".equals(ok))preview.dismiss();else{preview.setMessage("Seu texto está preservado abaixo. Copie-o, ou descarte o rascunho atual e volte ao agente escolhido para usá-lo.");review.setSelectAllOnFocus(true);}});
  }));preview.show();
 }
 @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==SCAN&&result==RESULT_OK&&data!=null)connect(data.getStringExtra("qr"));}
 private void paste(){EditText input=new EditText(this);input.setHint("https://…/#pair=…");input.setSingleLine(true);new AlertDialog.Builder(this).setTitle("Link de pareamento do PC").setView(input).setPositiveButton("Conectar",(dialog,which)->connect(input.getText().toString())).setNegativeButton("Cancelar",null).show();}
 private void disconnect(){if(audio!=null)audio.cancel();web.stopLoading();origin="";getPreferences(MODE_PRIVATE).edit().clear().apply();CookieManager.getInstance().removeAllCookies(done->CookieManager.getInstance().flush());web.clearCache(true);web.clearHistory();web.loadUrl("about:blank");status.setText("Desconectado. Para revogar a sessão, use Conectar celular no PC.");}
 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
 @Override protected void onPause(){if(audio!=null)audio.cancel();super.onPause();}
 @Override protected void onDestroy(){if(audio!=null)audio.cancel();web.destroy();super.onDestroy();}
}
