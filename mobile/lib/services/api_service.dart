import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class ApiService {
  static const String baseUrl = 'https://servemyfood.fusionengine.in/api/v1';

  String? _accessToken;
  String? userName;
  String? role;
  String? restaurantName;

  Future<void> loadSession() async {
    final prefs = await SharedPreferences.getInstance();
    _accessToken = prefs.getString('access_token');
    userName = prefs.getString('user_name');
    role = prefs.getString('user_role');
    restaurantName = prefs.getString('restaurant_name');
  }

  bool get isLoggedIn => _accessToken != null && _accessToken!.isNotEmpty;

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        if (_accessToken != null) 'Authorization': 'Bearer $_accessToken',
      };

  Future<void> login(String email, String password) async {
    final res = await http.post(
      Uri.parse('$baseUrl/auth/login/'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'email': email, 'password': password}),
    );
    if (res.statusCode != 200) {
      throw Exception('Login failed (${res.statusCode})');
    }
    final data = jsonDecode(res.body) as Map<String, dynamic>;
    _accessToken = data['access'] as String?;
    final user = (data['user'] as Map<String, dynamic>?) ?? {};
    userName = (user['full_name'] as String?) ?? email.split('@').first;
    final memberships = (user['memberships'] as List?) ?? [];
    if (memberships.isNotEmpty) {
      final m = memberships.first as Map<String, dynamic>;
      role = (m['role'] as String?) ?? 'WAITER';
      restaurantName = (m['tenant_name'] as String?) ?? 'ServeMyFood';
    } else {
      role = 'WAITER';
      restaurantName = 'ServeMyFood';
    }

    final prefs = await SharedPreferences.getInstance();
    if (_accessToken != null) await prefs.setString('access_token', _accessToken!);
    await prefs.setString('user_name', userName ?? 'Staff');
    await prefs.setString('user_role', role ?? 'WAITER');
    await prefs.setString('restaurant_name', restaurantName ?? 'ServeMyFood');
  }

  Future<void> logout() async {
    _accessToken = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('access_token');
  }

  Future<Map<String, dynamic>> getSummary() async {
    final res = await http.get(Uri.parse('$baseUrl/waiter/summary/'), headers: _headers);
    if (res.statusCode != 200) throw Exception('Summary error ${res.statusCode}');
    return jsonDecode(res.body) as Map<String, dynamic>;
  }

  Future<List<dynamic>> getTables() async {
    final res = await http.get(Uri.parse('$baseUrl/venues/tables/'), headers: _headers);
    if (res.statusCode != 200) throw Exception('Tables error ${res.statusCode}');
    final body = jsonDecode(res.body);
    return body is List ? body : (body['results'] as List? ?? []);
  }

  Future<List<dynamic>> getOrders() async {
    final res = await http.get(Uri.parse('$baseUrl/orders/'), headers: _headers);
    if (res.statusCode != 200) throw Exception('Orders error ${res.statusCode}');
    final body = jsonDecode(res.body);
    return body is List ? body : (body['results'] as List? ?? []);
  }

  Future<void> serveOrder(String orderId) async {
    final res = await http.post(Uri.parse('$baseUrl/orders/$orderId/serve/'), headers: _headers);
    if (res.statusCode >= 400) throw Exception('Serve error ${res.statusCode}');
  }

  Future<List<dynamic>> getRequests() async {
    final res = await http.get(
      Uri.parse('$baseUrl/orders/service-requests/?status=PENDING'),
      headers: _headers,
    );
    if (res.statusCode != 200) throw Exception('Requests error ${res.statusCode}');
    final body = jsonDecode(res.body);
    return body is List ? body : (body['results'] as List? ?? []);
  }

  Future<void> acknowledgeRequest(String id) async {
    await http.post(Uri.parse('$baseUrl/orders/service-requests/$id/acknowledge/'), headers: _headers);
  }

  Future<void> completeRequest(String id) async {
    await http.post(Uri.parse('$baseUrl/orders/service-requests/$id/complete/'), headers: _headers);
  }
}
