package app.fluorite.notes;

import android.graphics.Color;
import android.view.View;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 앱 테마(다크/라이트)에 맞춰 창 바탕색을 바꾼다.
 * 상태 표시줄·내비게이션 막대 뒤는 웹 화면이 아니라 창 바탕색이 보이므로,
 * 폰이 라이트 모드이고 앱이 다크일 때 위쪽에 흰 띠가 생기지 않게 한다.
 */
@CapacitorPlugin(name = "WindowBackground")
public class WindowBackgroundPlugin extends Plugin {
    @PluginMethod
    public void setColor(final PluginCall call) {
        final String hex = call.getString("color", "#1e1e1e");
        getActivity().runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    int color = Color.parseColor(hex);
                    View decor = getActivity().getWindow().getDecorView();
                    decor.setBackgroundColor(color);
                    View root = decor.getRootView();
                    if (root != null) root.setBackgroundColor(color);
                    call.resolve();
                } catch (Exception e) {
                    call.reject("색을 적용하지 못했습니다: " + e.getMessage());
                }
            }
        });
    }
}
