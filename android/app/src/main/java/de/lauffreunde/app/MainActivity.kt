package de.lauffreunde.app

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(HealthSyncPlugin::class.java)
        registerPlugin(UpdaterPlugin::class.java)
        registerPlugin(PushPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
