package mz.tihlo;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;

/**
 * A cópia do site guardada no telemóvel. A app abre sempre por ela, por isso abre logo e sem rede.
 * Uma versão nova do site é descarregada para "web-novo" e só passa a valer na abertura seguinte, inteira ou nada.
 */
final class Copia {
  static final String[] NOMES = {"index.html", "i18n-en.js"};
  final File web, novo, biblioteca, visto; final int versao;

  Copia(File pasta, int versao) { this.versao = versao; web = new File(pasta, "web"); novo = new File(pasta, "web-novo"); biblioteca = new File(pasta, "jspdf.js"); visto = new File(pasta, "visto"); }

  /** No arranque: troca para a cópia nova, e apaga a que ficou de um APK anterior. */
  void arrancar() {
    if (pronta(novo)) { apagar(web); if (!novo.renameTo(web)) apagar(novo); }
    if (!pronta(web)) { apagar(web); visto.delete(); }
  }
  /** O Cloudflare não marca a versão da página, por isso cada procura gasta cerca de 65 KB: só de tempos a tempos. */
  boolean horaDeVer(long agora, long espera) { long v = visto.lastModified(); return v == 0 || agora < v || agora - v >= espera; }
  /** O ficheiro guardado, ou null: nesse caso serve o que veio dentro do APK. */
  File ficheiro(String nome) { File f = new File(web, nome); return f.isFile() ? f : null; }

  /** Descarrega o que mudou no site. Devolve true se há uma versão nova à espera. */
  boolean actualizar(String site) throws IOException {
    String[] tem = marcas(web), traz = new String[NOMES.length]; byte[][] b = new byte[NOMES.length][]; boolean mudou = false;
    for (int i = 0; i < NOMES.length; i++) {
      Resposta r = pedir(site + (i == 0 ? "/" : "/" + NOMES[i]), tem == null ? null : tem[i + 1]);
      if (r.n == 304) { b[i] = Files.readAllBytes(new File(web, NOMES[i]).toPath()); traz[i] = tem[i + 1]; continue; }
      if (r.n != 200 || !inteiro(i, r.corpo)) return false;
      b[i] = r.corpo; traz[i] = r.marca == null ? "" : r.marca; if (tem == null || !Arrays.equals(b[i], Files.readAllBytes(new File(web, NOMES[i]).toPath()))) mudou = true;
    }
    Files.write(visto.toPath(), new byte[0]); if (!mudou) return false;
    apagar(novo); if (!novo.mkdirs()) return false;
    for (int i = 0; i < NOMES.length; i++) Files.write(new File(novo, NOMES[i]).toPath(), b[i]);
    Files.write(new File(novo, "pronta").toPath(), (versao + "\n" + String.join("\n", traz) + "\nfim").getBytes(StandardCharsets.UTF_8));
    return true;
  }
  /** Guarda a biblioteca do relatório uma vez, para o PDF sair sem rede. */
  void guardarBiblioteca(String url) throws IOException {
    if (biblioteca.isFile()) return; Resposta r = pedir(url, null); if (r.n != 200 || !new String(r.corpo, StandardCharsets.UTF_8).contains("jsPDF")) return;
    File t = new File(biblioteca.getPath() + ".tmp"); Files.write(t.toPath(), r.corpo); if (!t.renameTo(biblioteca)) t.delete();
  }

  static boolean inteiro(int i, byte[] b) { String t = new String(b, StandardCharsets.UTF_8); return i == 0 ? t.contains("TihloApp") && t.trim().endsWith("</html>") : t.contains("TIHLO_EN"); }
  String[] marcas(File p) {
    try { String[] l = new String(Files.readAllBytes(new File(p, "pronta").toPath()), StandardCharsets.UTF_8).split("\n", -1); return l.length == NOMES.length + 2 && l[0].equals(String.valueOf(versao)) && l[l.length - 1].equals("fim") ? l : null; } catch (IOException e) { return null; }
  }
  boolean pronta(File p) { if (marcas(p) == null) return false; for (String n : NOMES) if (!new File(p, n).isFile()) return false; return true; }
  static void apagar(File p) { File[] l = p.listFiles(); if (l != null) for (File f : l) apagar(f); p.delete(); }

  static final class Resposta { int n; byte[] corpo; String marca; }
  static Resposta pedir(String url, String marca) throws IOException {
    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
    try {
      c.setConnectTimeout(15000); c.setReadTimeout(30000); c.setUseCaches(false); c.setInstanceFollowRedirects(false);
      if (marca != null && !marca.isEmpty()) c.setRequestProperty("If-None-Match", marca);
      Resposta r = new Resposta(); r.n = c.getResponseCode(); r.marca = c.getHeaderField("ETag"); if (r.n != 200) return r;
      try (InputStream e = c.getInputStream()) { ByteArrayOutputStream s = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n; while ((n = e.read(b)) > 0) { s.write(b, 0, n); if (s.size() > 5_000_000) throw new IOException("grande demais"); } r.corpo = s.toByteArray(); }
      return r;
    } finally { c.disconnect(); }
  }
}
