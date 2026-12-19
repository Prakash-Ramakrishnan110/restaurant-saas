import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'api_service.dart';

class NotificationService {
  static const String staffAlertsChannelId = 'servemyfood_staff_alerts_v2';
  static const String _bellSoundName = 'waiter_bell';
  static final FlutterLocalNotificationsPlugin _plugin = FlutterLocalNotificationsPlugin();
  static final FlutterTts _tts = FlutterTts();
  static final Map<String, DateTime> _recentAlerts = {};
  static bool _initialized = false;
  static bool _fcmBound = false;

  static bool _shouldSkipDuplicate(String title, String body) {
    final key = '${title.trim().toLowerCase()}|${body.trim().toLowerCase()}';
    final now = DateTime.now();
    _recentAlerts.removeWhere((_, ts) => now.difference(ts).inSeconds > 15);
    final prev = _recentAlerts[key];
    if (prev != null && now.difference(prev).inSeconds < 12) {
      return true;
    }
    _recentAlerts[key] = now;
    return false;
  }

  static Future<void> init() async {
    if (_initialized) return;
    const androidInit = AndroidInitializationSettings('@mipmap/ic_launcher');
    const settings = InitializationSettings(android: androidInit);
    await _plugin.initialize(settings: settings);
    final androidImpl =
        _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    await androidImpl?.requestNotificationsPermission();
    await androidImpl?.createNotificationChannel(
      const AndroidNotificationChannel(
        staffAlertsChannelId,
        'ServeMyFood Bell & Voice Alerts',
        description: 'Loud restaurant bell for new orders, ready food, and guest calls',
        importance: Importance.max,
        playSound: true,
        sound: RawResourceAndroidNotificationSound(_bellSoundName),
        enableVibration: true,
      ),
    );
    await _tts.setSpeechRate(0.5);
    await _tts.setVolume(1.0);
    _initialized = true;
  }

  static Future<void> setupPush(ApiService api) async {
    try {
      await init();
      final messaging = FirebaseMessaging.instance;
      await messaging.requestPermission(
        alert: true,
        badge: true,
        sound: true,
      );
      await messaging.setForegroundNotificationPresentationOptions(
        alert: true,
        badge: true,
        sound: true,
      );
      final token = await messaging.getToken();
      if (token != null && token.isNotEmpty) {
        await api.registerPushToken(token);
      }
      if (!_fcmBound) {
        _fcmBound = true;
        messaging.onTokenRefresh.listen((newToken) {
          api.registerPushToken(newToken);
        });
        FirebaseMessaging.onMessage.listen((RemoteMessage message) {
          final title =
              (message.notification?.title ?? message.data['title'] ?? 'ServeMyFood Alert')
                  .toString();
          final body = (message.notification?.body ?? message.data['body'] ?? '').toString();
          if (body.trim().isEmpty) return;
          showAlert(
            id: DateTime.now().millisecondsSinceEpoch.remainder(100000),
            title: title,
            body: body,
            speak: true,
          );
        });
      }
    } catch (_) {
      // Ignore FCM init errors on devices without Google Play Services
    }
  }

  static Future<void> speakAlert(String text, {bool tamil = false}) async {
    try {
      await init();
      await _tts.setLanguage(tamil ? 'ta-IN' : 'en-IN');
      await _tts.setVolume(1.0);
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
    if (_shouldSkipDuplicate(title, body)) return;
    await init();
    const androidDetails = AndroidNotificationDetails(
      staffAlertsChannelId,
      'ServeMyFood Bell & Voice Alerts',
      channelDescription: 'Loud restaurant bell for new orders, ready food, and guest calls',
      importance: Importance.max,
      priority: Priority.high,
      playSound: true,
      sound: RawResourceAndroidNotificationSound(_bellSoundName),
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
