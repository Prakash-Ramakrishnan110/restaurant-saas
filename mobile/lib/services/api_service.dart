import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class ApiService {
  static const String baseUrl = 'https://servemyfood.fusionengine.in/api/v1';
  static const FlutterSecureStorage _secureStorage = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );

  String? _accessToken;
  String? _refreshToken;
  bool sessionExpired = false;
  bool mustChangePassword = false;
  String? userName;
  String? role;
  String? restaurantName;
  String? branchId;

  Future<String?> _readSecure(String key) async {
    try {
      return await _secureStorage.read(key: key);
    } catch (_) {
      try {
        await _secureStorage.deleteAll();
      } catch (_) {}
      return null;
    }
  }

  Future<void> _writeSecure(String key, String value) async {
    try {
      await _secureStorage.write(key: key, value: value);
    } catch (_) {
      try {
        await _secureStorage.deleteAll();
        await _secureStorage.write(key: key, value: value);
      } catch (_) {}
    }
  }

  Future<void> _deleteSecure(String key) async {
    try {
      await _secureStorage.delete(key: key);
    } catch (_) {}
  }

  Future<void> loadSession() async {
    final prefs = await SharedPreferences.getInstance();
    _accessToken = await _readSecure('access_token');
    _refreshToken = await _readSecure('refresh_token');

    // One-time migration from plain SharedPreferences to EncryptedSharedPreferences
    final legacyAccess = prefs.getString('access_token');
    final legacyRefresh = prefs.getString('refresh_token');
    if ((_accessToken == null || _accessToken!.isEmpty) && legacyAccess != null && legacyAccess.isNotEmpty) {
      _accessToken = legacyAccess;
      await _writeSecure('access_token', legacyAccess);
    }
    if ((_refreshToken == null || _refreshToken!.isEmpty) && legacyRefresh != null && legacyRefresh.isNotEmpty) {
      _refreshToken = legacyRefresh;
      await _writeSecure('refresh_token', legacyRefresh);
    }
    if (legacyAccess != null) await prefs.remove('access_token');
    if (legacyRefresh != null) await prefs.remove('refresh_token');

    userName = prefs.getString('user_name');
    role = prefs.getString('user_role');
    restaurantName = prefs.getString('restaurant_name');
    branchId = prefs.getString('branch_id');
  }

  bool get isLoggedIn => _accessToken != null && _accessToken!.isNotEmpty;

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        if (_accessToken != null) 'Authorization': 'Bearer $_accessToken',
      };

  Future<void> login(String email, String password) async {
    final prefs = await SharedPreferences.getInstance();
    var deviceId = prefs.getString('device_id');
    if (deviceId == null || deviceId.isEmpty) {
      deviceId = 'android-${DateTime.now().millisecondsSinceEpoch}';
      await prefs.setString('device_id', deviceId);
    }
    final res = await http.post(
      Uri.parse('$baseUrl/auth/native/login/'),
      headers: {
        'Content-Type': 'application/json',
        'X-Client': 'android-staff',
      },
      body: jsonEncode({
        'email': email,
        'password': password,
        'device_id': deviceId,
        'app_version': '2.0.0',
        'device_name': 'Android Waiter',
      }),
    );
    if (res.statusCode != 200) {
      throw Exception('Login failed (${res.statusCode})');
    }
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    _accessToken = data['access'] as String?;
    _refreshToken = data['refresh'] as String?;
    sessionExpired = false;
    final user = (data['user'] as Map<String, dynamic>?) ?? {};
    userName = (user['full_name'] as String?) ?? email.split('@').first;
    mustChangePassword = user['must_change_password'] == true;
    final memberships = (user['memberships'] as List?) ?? [];
    if (memberships.isNotEmpty) {
      final m = memberships.first as Map<String, dynamic>;
      role = (m['role'] as String?) ?? 'WAITER';
      restaurantName = (m['tenant_name'] as String?) ?? 'ServeMyFood';
      final branches = (m['branch_ids'] as List?) ?? [];
      if (branches.isNotEmpty) branchId = branches.first.toString();
    } else {
      role = 'WAITER';
      restaurantName = 'ServeMyFood';
    }

    if (_accessToken != null) await _writeSecure('access_token', _accessToken!);
    if (_refreshToken != null) await _writeSecure('refresh_token', _refreshToken!);
    await prefs.setString('user_name', userName ?? 'Staff');
    await prefs.setString('user_role', role ?? 'WAITER');
    await prefs.setString('restaurant_name', restaurantName ?? 'ServeMyFood');
    if (branchId != null) await prefs.setString('branch_id', branchId!);
  }

  Future<void> registerPushToken(String token) async {
    if (!isLoggedIn || token.trim().isEmpty) return;
    final prefs = await SharedPreferences.getInstance();
    var deviceId = prefs.getString('device_id');
    if (deviceId == null || deviceId.isEmpty) {
      deviceId = 'android-${DateTime.now().millisecondsSinceEpoch}';
      await prefs.setString('device_id', deviceId);
    }
    try {
      await http.put(
        Uri.parse('$baseUrl/devices/me/'),
        headers: _headers,
        body: jsonEncode({
          'device_id': deviceId,
          'device_name': 'Android Waiter',
          'app_version': '2.0.0',
          'push_token': token.trim(),
          'push_enabled': true,
        }),
      );
    } catch (_) {
      // Non-fatal: will retry on next launch / token refresh
    }
  }

  Future<void> logout() async {
    _accessToken = null;
    _refreshToken = null;
    mustChangePassword = false;
    await _deleteSecure('access_token');
    await _deleteSecure('refresh_token');
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('access_token');
    await prefs.remove('refresh_token');
  }

  Future<void> changePassword(String currentPassword, String newPassword) async {
    final res = await http.post(
      Uri.parse('$baseUrl/auth/change-password/'),
      headers: _headers,
      body: jsonEncode({
        'current_password': currentPassword,
        'new_password': newPassword,
      }),
    );
    if (res.statusCode >= 400) {
      throw Exception('Password change failed (${res.statusCode})');
    }
    mustChangePassword = false;
  }

  Future<bool>? _refreshInFlight;

  Future<bool> _tryRefreshToken() async {
    if (_refreshInFlight != null) return _refreshInFlight!;
    _refreshInFlight = _doRefreshToken();
    try {
      return await _refreshInFlight!;
    } finally {
      _refreshInFlight = null;
    }
  }

  Future<bool> _doRefreshToken() async {
    if (_refreshToken == null || _refreshToken!.isEmpty) return false;
    final prefs = await SharedPreferences.getInstance();
    final deviceId = prefs.getString('device_id') ?? 'android-waiter';
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/auth/native/refresh/'),
        headers: {
          'Content-Type': 'application/json',
          'X-Client': 'android-staff',
        },
        body: jsonEncode({'refresh': _refreshToken, 'device_id': deviceId}),
      );
      if (res.statusCode == 401 || res.statusCode == 400) {
        sessionExpired = true;
        await logout();
        return false;
      }
      if (res.statusCode != 200) return false;
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      final newAccess = data['access'] as String?;
      final newRefresh = data['refresh'] as String?;
      if (newAccess == null || newAccess.isEmpty) return false;
      _accessToken = newAccess;
      if (newRefresh != null && newRefresh.isNotEmpty) {
        _refreshToken = newRefresh;
      }
      await _writeSecure('access_token', newAccess);
      if (_refreshToken != null) await _writeSecure('refresh_token', _refreshToken!);
      return true;
    } catch (_) {
      // Transient network error: keep session, do not log out
      return false;
    }
  }

  Future<http.Response> _authedGet(String path) async {
    var res = await http.get(Uri.parse('$baseUrl$path'), headers: _headers);
    if (res.statusCode == 401 && await _tryRefreshToken()) {
      res = await http.get(Uri.parse('$baseUrl$path'), headers: _headers);
    }
    return res;
  }

  Future<Map<String, dynamic>> getSummary() async {
    final res = await _authedGet('/waiter/summary/');
    if (res.statusCode != 200) throw Exception('Summary error ${res.statusCode}');
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<List<dynamic>> getTables() async {
    final params = <String>[
      if (branchId != null && branchId!.isNotEmpty) 'branch_id=$branchId',
      if (role == 'WAITER') 'assigned_to_me=1',
    ];
    final q = params.isNotEmpty ? '?${params.join('&')}' : '';
    final res = await _authedGet('/tables/$q');
    if (res.statusCode != 200) throw Exception('Tables error ${res.statusCode}');
    final body = jsonDecode(res.body);
    return body is List ? body : (body['results'] as List? ?? []);
  }

  Future<List<dynamic>> getOrders() async {
    final q = (branchId != null && branchId!.isNotEmpty) ? '?branch_id=$branchId' : '';
    final res = await _authedGet('/orders/$q');
    if (res.statusCode != 200) throw Exception('Orders error ${res.statusCode}');
    final body = jsonDecode(res.body);
    return body is List ? body : (body['results'] as List? ?? []);
  }

  Future<void> serveOrder(String orderId) async {
    final res = await http.post(Uri.parse('$baseUrl/orders/$orderId/serve/'), headers: _headers);
    if (res.statusCode >= 400) throw Exception('Serve error ${res.statusCode}');
  }

  Future<List<dynamic>> getRequests() async {
    final res = await _authedGet('/orders/service-requests/?status=PENDING');
    if (res.statusCode != 200) throw Exception('Requests error ${res.statusCode}');
    final body = jsonDecode(res.body);
    return body is List ? body : (body['results'] as List? ?? []);
  }

  Future<void> acknowledgeRequest(String id) async {
    final res = await http.post(
      Uri.parse('$baseUrl/orders/service-requests/$id/acknowledge/'),
      headers: _headers,
    );
    if (res.statusCode >= 400) throw Exception('Acknowledge failed (${res.statusCode})');
  }

  Future<void> completeRequest(String id) async {
    final res = await http.post(
      Uri.parse('$baseUrl/orders/service-requests/$id/resolve/'),
      headers: _headers,
    );
    if (res.statusCode >= 400) throw Exception('Resolve failed (${res.statusCode})');
  }

  Future<void> requestBill(String tableId, String tableLabel) async {
    final res = await http.post(
      Uri.parse('$baseUrl/orders/service-requests/'),
      headers: _headers,
      body: jsonEncode({
        if (branchId != null && branchId!.isNotEmpty) 'branch_id': branchId,
        'table_id': tableId,
        'request_type': 'BILL',
        'notes': 'Bill requested by waiter for $tableLabel',
      }),
    );
    if (res.statusCode >= 400) throw Exception('Bill request failed (${res.statusCode})');
  }

  Future<List<dynamic>> getMenuItems() async {
    final q = (branchId != null && branchId!.isNotEmpty) ? '?branch_id=$branchId' : '';
    final res = await _authedGet('/menu/items/$q');
    if (res.statusCode != 200) throw Exception('Menu error ${res.statusCode}');
    final body = jsonDecode(res.body);
    return body is List ? body : (body['results'] as List? ?? []);
  }

  Future<String?> _ensureOpenSession(String tableId) async {
    final res = await _authedGet('/table-sessions/?status=OPEN');
    if (res.statusCode == 200) {
      final body = jsonDecode(res.body);
      final list = body is List ? body : (body['results'] as List? ?? []);
      for (final s in list) {
        final t = s['table'];
        final tid = t is Map ? t['id']?.toString() : t?.toString();
        if (tid == tableId) return s['id']?.toString();
      }
    }
    final openRes = await http.post(
      Uri.parse('$baseUrl/table-sessions/open/'),
      headers: _headers,
      body: jsonEncode({'table_id': tableId, 'guest_count': 2}),
    );
    if (openRes.statusCode < 400) {
      final data = jsonDecode(openRes.body) as Map<String, dynamic>;
      return data['id']?.toString();
    }
    return null;
  }

  Future<Map<String, dynamic>> createOrder({
    required String? tableId,
    String? fallbackBranchId,
    required List<Map<String, dynamic>> items,
    String notes = '',
  }) async {
    String? sessionId;
    if (tableId != null && tableId.isNotEmpty) {
      sessionId = await _ensureOpenSession(tableId);
    }
    final resolvedBranch = (branchId != null && branchId!.isNotEmpty) ? branchId : fallbackBranchId;
    final payload = {
      if (resolvedBranch != null && resolvedBranch.isNotEmpty) 'branch_id': resolvedBranch,
      if (sessionId != null) 'table_session_id': sessionId,
      'order_workflow': sessionId != null ? 'TABLE_SERVICE' : 'COUNTER_TOKEN',
      'notes': notes,
      'idempotency_key': 'flt-${DateTime.now().millisecondsSinceEpoch}',
      'items': items,
    };
    try {
      final res = await http.post(
        Uri.parse('$baseUrl/orders/'),
        headers: _headers,
        body: jsonEncode(payload),
      );
      if (res.statusCode >= 400) throw Exception('Order failed (${res.statusCode}): ${res.body}');
      return jsonDecode(res.body) as Map<String, dynamic>;
    } catch (e) {
      if (e.toString().contains('Order failed')) rethrow;
      await _enqueueOfflineOrder(payload);
      return {'queued': true};
    }
  }

  Future<void> _enqueueOfflineOrder(Map<String, dynamic> payload) async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getStringList('offline_order_queue') ?? [];
    raw.add(jsonEncode(payload));
    await prefs.setStringList('offline_order_queue', raw);
  }

  Future<int> getOfflineQueueCount() async {
    final prefs = await SharedPreferences.getInstance();
    return (prefs.getStringList('offline_order_queue') ?? []).length;
  }

  Future<int> syncOfflineQueue() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getStringList('offline_order_queue') ?? [];
    if (raw.isEmpty) return 0;
    final remaining = <String>[];
    int synced = 0;
    for (final entry in raw) {
      try {
        final res = await http.post(
          Uri.parse('$baseUrl/orders/'),
          headers: _headers,
          body: entry,
        );
        if (res.statusCode < 400) {
          synced++;
        } else {
          remaining.add(entry);
        }
      } catch (_) {
        remaining.add(entry);
      }
    }
    await prefs.setStringList('offline_order_queue', remaining);
    return synced;
  }

  Future<void> openTableSession(String tableId, int guestCount) async {
    final res = await http.post(
      Uri.parse('$baseUrl/table-sessions/open/'),
      headers: _headers,
      body: jsonEncode({'table_id': tableId, 'guest_count': guestCount}),
    );
    if (res.statusCode >= 400) throw Exception('Open table failed (${res.statusCode})');
  }

  Future<void> transferTable(String fromTableId, String toTableId) async {
    final res = await http.post(
      Uri.parse('$baseUrl/table-sessions/transfer/'),
      headers: _headers,
      body: jsonEncode({'from_table_id': fromTableId, 'to_table_id': toTableId}),
    );
    if (res.statusCode >= 400) throw Exception('Transfer failed (${res.statusCode})');
  }

  Future<Map<String, dynamic>?> getTableUpiQr(String tableId) async {
    final res = await _authedGet('/table-sessions/?status=OPEN');
    if (res.statusCode != 200) return null;
    final body = jsonDecode(res.body);
    final list = body is List ? body : (body['results'] as List? ?? []);
    String? sessionId;
    for (final s in list) {
      final t = s['table'];
      final tid = t is Map ? t['id']?.toString() : t?.toString();
      if (tid == tableId) {
        sessionId = s['id']?.toString();
        break;
      }
    }
    if (sessionId == null) return null;
    final qrRes = await _authedGet('/table-sessions/$sessionId/upi-qr/');
    if (qrRes.statusCode != 200) return null;
    final qrData = jsonDecode(qrRes.body) as Map<String, dynamic>;
    qrData['session_id'] = sessionId;
    return qrData;
  }

  Future<Map<String, dynamic>?> getSessionBill(String sessionId) async {
    final res = await http.get(
      Uri.parse('$baseUrl/orders/billing/session/$sessionId/'),
      headers: _headers,
    );
    if (res.statusCode == 200) {
      return jsonDecode(res.body) as Map<String, dynamic>;
    }
    return null;
  }

  Future<bool> settleTableUpi(
    String sessionId,
    int amountPaise,
    String? reference, {
    String? whatsappPhone,
  }) async {
    final res = await http.post(
      Uri.parse('$baseUrl/orders/billing/session/$sessionId/settle/'),
      headers: _headers,
      body: jsonEncode({
        'payment_method': 'UPI',
        'amount_tendered_paise': amountPaise,
        if (reference != null && reference.trim().isNotEmpty) 'payment_reference': reference.trim(),
      }),
    );
    if (res.statusCode >= 400) throw Exception('Settlement failed (${res.statusCode})');
    final inv = jsonDecode(res.body) as Map<String, dynamic>;
    final invoiceId = inv['id']?.toString();
    final phone = (whatsappPhone ?? '').trim();
    if (invoiceId != null && phone.isNotEmpty) {
      final waRes = await http.post(
        Uri.parse('$baseUrl/orders/invoices/$invoiceId/send-whatsapp/'),
        headers: _headers,
        body: jsonEncode({'phone': phone}),
      );
      return waRes.statusCode < 400;
    }
    return false;
  }

  Future<Map<String, dynamic>?> getOrderUpiQr(String orderId) async {
    final res = await http.get(
      Uri.parse('$baseUrl/orders/$orderId/upi-qr/'),
      headers: _headers,
    );
    if (res.statusCode == 200) {
      return jsonDecode(res.body) as Map<String, dynamic>;
    }
    return null;
  }

  Future<bool> settleOrder(
    String orderId,
    String paymentMethod,
    int amountPaise, {
    String? reference,
    String? whatsappPhone,
  }) async {
    final res = await http.post(
      Uri.parse('$baseUrl/orders/billing/order/$orderId/settle/'),
      headers: _headers,
      body: jsonEncode({
        'payment_method': paymentMethod,
        'amount_tendered_paise': amountPaise,
        if (reference != null && reference.trim().isNotEmpty) 'payment_reference': reference.trim(),
      }),
    );
    if (res.statusCode >= 400) throw Exception('Settlement failed (${res.statusCode})');
    final inv = jsonDecode(res.body) as Map<String, dynamic>;
    final invoiceId = inv['id']?.toString();
    final phone = (whatsappPhone ?? '').trim();
    if (invoiceId != null && phone.isNotEmpty) {
      final waRes = await http.post(
        Uri.parse('$baseUrl/orders/invoices/$invoiceId/send-whatsapp/'),
        headers: _headers,
        body: jsonEncode({'phone': phone}),
      );
      return waRes.statusCode < 400;
    }
    return false;
  }
}
