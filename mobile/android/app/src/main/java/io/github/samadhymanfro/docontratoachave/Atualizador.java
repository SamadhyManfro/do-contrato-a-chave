package io.github.samadhymanfro.docontratoachave;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * Baixa a versão nova dos Releases do projeto, confere o SHA-256 publicado pelo GitHub e abre a instalação do Android.
 * O próprio Android só aceita a troca se o arquivo tiver a mesma assinatura do app instalado.
 */
@CapacitorPlugin(name = "Atualizador")
public class Atualizador extends Plugin {

    private static final String ORIGEM = "https://github.com/SamadhyManfro/do-contrato-a-chave/releases/download/";
    private static final long MAXIMO = 200L * 1024 * 1024;
    private volatile boolean ocupado = false;

    private File arquivo() {
        return new File(new File(getContext().getCacheDir(), "atualizacao"), "versao-nova.apk");
    }

    @Override
    public void load() {
        arquivo().delete(); // sobra de uma atualização anterior
    }

    private boolean origemAceita(String url) {
        if (url.startsWith(ORIGEM) && url.substring(ORIGEM.length()).matches("v[0-9.]+/[A-Za-z0-9.-]+\\.apk") && !url.contains("..")) return true;
        boolean teste = (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        return teste && url.startsWith("http://127.0.0.1:");
    }

    /** Nome que aparece na lista de aparelhos sincronizando. */
    @PluginMethod
    public void aparelho(PluginCall call) {
        String nome = Settings.Global.getString(getContext().getContentResolver(), Settings.Global.DEVICE_NAME);
        if (nome == null || nome.trim().isEmpty()) nome = Build.MANUFACTURER + " " + Build.MODEL;
        call.resolve(new JSObject().put("nome", nome));
    }

    @PluginMethod
    public void atualizar(PluginCall call) {
        String url = call.getString("url", ""), sha256 = call.getString("sha256", "");
        if (!origemAceita(url) || !sha256.matches("[a-f0-9]{64}")) {
            call.reject("Endereço não permitido");
            return;
        }
        if (ocupado) {
            call.reject("A atualização já está em andamento");
            return;
        }
        ocupado = true;
        new Thread(() -> {
            try {
                baixar(url, sha256);
                getActivity().runOnUiThread(() -> pedirOuInstalar(call));
            } catch (Exception e) {
                arquivo().delete();
                call.reject(e instanceof Recusado ? e.getMessage() : "A internet parou durante o download");
            } finally {
                ocupado = false;
            }
        }).start();
    }

    private static class Recusado extends IOException {
        Recusado(String motivo) { super(motivo); }
    }

    private void baixar(String url, String sha256) throws Exception {
        File destino = arquivo();
        File pasta = destino.getParentFile();
        if (!pasta.isDirectory() && !pasta.mkdirs()) throw new Recusado("Sem espaço para baixar a atualização");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(45000);
        try {
            if (c.getResponseCode() != 200) throw new Recusado("O GitHub respondeu " + c.getResponseCode());
            long total = c.getContentLengthLong(), lidos = 0;
            if (total > 0 && pasta.getUsableSpace() < total * 2) throw new Recusado("Sem espaço para baixar a atualização");
            MessageDigest h = MessageDigest.getInstance("SHA-256");
            int ultimo = -1;
            try (InputStream de = c.getInputStream(); OutputStream para = new FileOutputStream(destino)) {
                byte[] parte = new byte[65536];
                for (int n; (n = de.read(parte)) > 0; ) {
                    lidos += n;
                    if (lidos > MAXIMO) throw new Recusado("O arquivo é grande demais");
                    h.update(parte, 0, n);
                    para.write(parte, 0, n);
                    int porcento = total > 0 ? (int) (lidos * 100 / total) : 0;
                    if (porcento != ultimo) {
                        ultimo = porcento;
                        notifyListeners("andamento", new JSObject().put("porcento", porcento));
                    }
                }
            }
            StringBuilder hex = new StringBuilder();
            for (byte b : h.digest()) hex.append(String.format("%02x", b));
            if (!hex.toString().equals(sha256)) throw new Recusado("O arquivo baixado veio diferente do publicado e foi descartado");
        } finally {
            c.disconnect();
        }
    }

    /** Na primeira vez, o Android exige que a pessoa permita a instalação por este app. */
    private void pedirOuInstalar(PluginCall call) {
        if (getContext().getPackageManager().canRequestPackageInstalls()) {
            instalar(call);
            return;
        }
        notifyListeners("andamento", new JSObject().put("permissao", true));
        try {
            Uri app = Uri.parse("package:" + getContext().getPackageName());
            startActivityForResult(call, new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, app), "voltouDaPermissao");
        } catch (ActivityNotFoundException e) {
            call.reject("Este celular não permite instalar por aqui");
        }
    }

    @ActivityCallback
    private void voltouDaPermissao(PluginCall call, ActivityResult r) {
        if (call == null) return;
        if (getContext().getPackageManager().canRequestPackageInstalls()) instalar(call);
        else call.reject("Falta permitir a instalação de atualizações por este app");
    }

    private void instalar(PluginCall call) {
        try {
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", arquivo());
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            call.resolve();
        } catch (Exception e) {
            call.reject("Não foi possível abrir a instalação");
        }
    }
}
