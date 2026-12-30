package com.merasaathi.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    static boolean inFront;

    @Override
    public void onCreate(Bundle state) {
        registerPlugin(JobAlerts.class);
        super.onCreate(state);
    }

    @Override
    public void onStart() {
        super.onStart();
        inFront = true;
    }

    @Override
    public void onStop() {
        super.onStop();
        inFront = false;
    }
}
