package in.fusionengine.servemyfood.staff;

import android.graphics.Color;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        int navy = Color.parseColor("#0B1F3B");
        getWindow().getDecorView().setBackgroundColor(navy);
        getWindow().setStatusBarColor(navy);
        WindowInsetsControllerCompat controller =
            new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView());
        controller.setAppearanceLightStatusBars(true);
    }
}
