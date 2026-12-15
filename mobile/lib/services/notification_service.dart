import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_tts/flutter_tts.dart';

class NotificationService {
  static final FlutterLocalNotificationsPlugin _plugin = FlutterLocalNotificationsPlugin();
  static final FlutterTts _tts = FlutterTts();
  static bool _initialized = false;

  static Future<void> init() async {
    if (_initialized) return;
    const androidInit = AndroidInitializationSettings('@mipmap/ic_launcher');
    const settings = InitializationSettings(android: androidInit);
    await _plugin.initialize(settings: settings);
    await _plugin
        .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
        ?.requestNotificationsPermission();
    await _tts.setSpeechRate(0.5);
    await _tts.setVolume(1.0);
    _initialized = true;
  }

  static Future<void> speakAlert(String text, {bool tamil = false}) async {
    try {
      await init();
      await _tts.setLanguage(tamil ? 'ta-IN' : 'en-IN');
      await _tts.stop();
      await _tts.speak(text);
    } catch (_) {
      // Ignore TTS errors on devices without TTS engine
    }
  }

  static Future<void> showAlert({
    required int id,
    required String title,
    required String body,
    bool speak = true,
    bool tamil = false,
  }) async {
    await init();
    const androidDetails = AndroidNotificationDetails(
      'servemyfood_waiter_alerts',
      'Waiter Alerts',
      channelDescription: 'Ready orders and guest requests',
      importance: Importance.max,
      priority: Priority.high,
      playSound: true,
      enableVibration: true,
    );
    await _plugin.show(
      id: id,
      title: title,
      body: body,
      notificationDetails: const NotificationDetails(android: androidDetails),
    );
    if (speak) {
      await speakAlert(body, tamil: tamil);
    }
  }
}
