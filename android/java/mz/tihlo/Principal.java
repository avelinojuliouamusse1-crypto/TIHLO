package mz.tihlo;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** A janela do TIHLO: as páginas vêm do telemóvel, só a IA precisa de rede. */
public class Principal extends Activity {
  static final String SITE = "tihlo.avelinojuliouamusse1.workers.dev", PDFLIB = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
  final ExecutorService fundo = Executors.newSingleThreadExecutor();
  WebView web; Copia copia; volatile byte[] porGuardar;

  @SuppressLint("SetJavaScriptEnabled")
  @SuppressWarnings("deprecation")
  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    int versao = 0; try { versao = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode; } catch (Exception e) { /* fica 0 */ }
    copia = new Copia(getFilesDir(), versao); copia.arrancar();
    web = new WebView(this); web.setBackgroundColor(getColor(R.color.chao)); setContentView(web);
    // Nos Android que desenham por baixo das barras do sistema, a página encolhe para caber entre elas e o teclado.
    web.setOnApplyWindowInsetsListener((v, i) -> {
      if (Build.VERSION.SDK_INT >= 35) { android.graphics.Insets x = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout()); android.view.ViewGroup.MarginLayoutParams m = (android.view.ViewGroup.MarginLayoutParams) v.getLayoutParams(); m.setMargins(x.left, x.top, x.right, x.bottom); v.setLayoutParams(m); }
      return i;
    });
    WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowFileAccess(false); s.setAllowContentAccess(false);
    web.addJavascriptInterface(new Ponte(), "TihloApp");
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onJsConfirm(WebView v, String u, String m, JsResult r) { return perguntar(m, r, true); }
      @Override public boolean onJsAlert(WebView v, String u, String m, JsResult r) { return perguntar(m, r, false); }
    });
    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest q) { return "GET".equals(q.getMethod()) ? servir(q.getUrl()) : null; }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q) {
        Uri u = q.getUrl(); if ("https".equals(u.getScheme()) && SITE.equals(u.getHost())) return false;
        if ("https".equals(u.getScheme()) || "mailto".equals(u.getScheme()) || "tel".equals(u.getScheme())) try { startActivity(new Intent("tel".equals(u.getScheme()) ? Intent.ACTION_DIAL : Intent.ACTION_VIEW, u)); } catch (Exception e) { /* não há aplicação para isto */ }
        return true;
      }
    });
    if (b == null || web.restoreState(b) == null) web.loadUrl("https://" + SITE + "/?de=apk");
    // Espera pela página, para não lhe tirar rede; falhar não faz mal, tenta-se na próxima abertura.
    web.postDelayed(() -> { if (!fundo.isShutdown()) fundo.execute(() -> {
      try { if (copia.horaDeVer(System.currentTimeMillis(), 6 * 3600_000L)) copia.actualizar("https://" + SITE); } catch (Exception e) { /* sem rede */ }
      try { copia.guardarBiblioteca(PDFLIB); } catch (Exception e) { /* sem rede */ }
    }); }, 4000);
  }

  boolean perguntar(String m, JsResult r, boolean nao) {
    if (isFinishing()) { r.cancel(); return true; }
    AlertDialog.Builder a = new AlertDialog.Builder(this).setMessage(m).setPositiveButton(android.R.string.ok, (d, i) -> r.confirm()).setOnCancelListener(d -> r.cancel());
    if (nao) a.setNegativeButton(android.R.string.cancel, (d, i) -> r.cancel()); a.show(); return true;
  }
  /** Páginas: a cópia guardada ou a do APK. Tudo o resto (IA, letra) segue para a rede. */
  WebResourceResponse servir(Uri u) {
    HashMap<String, String> h = new HashMap<>(); h.put("Cache-Control", "no-store");
    try {
      if (PDFLIB.equals(u.toString())) return copia.biblioteca.isFile() ? new WebResourceResponse("text/javascript", "utf-8", 200, "OK", h, new FileInputStream(copia.biblioteca)) : null;
      if (!"https".equals(u.getScheme()) || !SITE.equals(u.getHost())) return null;
      String p = u.getPath() == null || u.getPath().isEmpty() || u.getPath().equals("/") ? "index.html" : u.getPath().substring(1); if (p.startsWith("api/") || p.contains("..")) return null;
      File f = copia.ficheiro(p); InputStream e = f != null ? new FileInputStream(f) : getAssets().open("web/" + p);
      String t = p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : p.endsWith(".png") ? "image/png" : p.endsWith(".webmanifest") ? "application/manifest+json" : "application/octet-stream";
      return new WebResourceResponse(t, t.startsWith("text/") ? "utf-8" : null, 200, "OK", h, e);
    } catch (IOException e) { return null; }
  }

  // Voltar fecha primeiro a janela aberta na página.
  @SuppressWarnings("deprecation")
  @Override public void onBackPressed() {
    web.evaluateJavascript("(()=>{const d=[...document.querySelectorAll('dialog[open]')].pop();if(!d)return 0;d.close();return 1})()", r -> { if (!"1".equals(r)) moveTaskToBack(true); });
  }
  @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); web.saveState(b); }
  @Override protected void onDestroy() { fundo.shutdownNow(); web.destroy(); super.onDestroy(); }

  void abrir(Uri u) { runOnUiThread(() -> { try { startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, "application/pdf").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); } catch (Exception e) { /* sem leitor de PDF: o ficheiro fica guardado */ } }); }
  @Override protected void onActivityResult(int q, int r, Intent i) {
    super.onActivityResult(q, r, i); byte[] b = porGuardar; porGuardar = null; if (q != 1 || r != RESULT_OK || i == null || i.getData() == null || b == null) return;
    try (OutputStream o = getContentResolver().openOutputStream(i.getData())) { o.write(b); } catch (Exception e) { return; } abrir(i.getData());
  }

  /** O que a página pode pedir à app. */
  class Ponte {
    /** Guarda o relatório em Transferências e abre-o. Responde "ok", "escolher" (Android antigo: a pessoa escolhe onde) ou "erro". */
    @JavascriptInterface public String guardar(String nome, String base64) {
      try {
        byte[] b = Base64.decode(base64, Base64.DEFAULT); String n = nome.replaceAll("[^A-Za-z0-9._-]", "-"); if (b.length < 5 || b[0] != '%' || b[1] != 'P' || !n.endsWith(".pdf")) return "erro";
        if (Build.VERSION.SDK_INT < 29) { porGuardar = b; runOnUiThread(() -> { try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/pdf").putExtra(Intent.EXTRA_TITLE, n), 1); } catch (Exception e) { porGuardar = null; } }); return "escolher"; }
        ContentResolver c = getContentResolver(); ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, n); v.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf"); v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        Uri u = c.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v); if (u == null) return "erro";
        try (OutputStream o = c.openOutputStream(u)) { o.write(b); } catch (Exception e) { c.delete(u, null, null); return "erro"; }
        abrir(u); return "ok";
      } catch (Exception e) { return "erro"; }
    }
    /** As barras do telemóvel seguem o tema escolhido. */
    @SuppressWarnings("deprecation")
    @JavascriptInterface public void barra(String cor, boolean escuro) {
      runOnUiThread(() -> { try {
        int c = Color.parseColor(cor); web.setBackgroundColor(c); getWindow().setStatusBarColor(c); getWindow().setNavigationBarColor(c); getWindow().getDecorView().setBackgroundColor(c);
        int f = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR; getWindow().getDecorView().setSystemUiVisibility(escuro ? 0 : f);
      } catch (Exception e) { /* cor inválida */ } });
    }
  }
}
