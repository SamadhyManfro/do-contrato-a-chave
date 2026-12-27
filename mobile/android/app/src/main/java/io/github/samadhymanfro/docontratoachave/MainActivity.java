package io.github.samadhymanfro.docontratoachave;

import android.os.Build;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(Atualizador.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // na lista de apps recentes não aparece a imagem com os valores
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(false);
    }
}
