import 'dart:async';
import 'package:flutter/material.dart';
import 'services/api_service.dart';
import 'theme/app_theme.dart';
import 'widgets/waiter_widgets.dart';

void main() {
  runApp(const ServeMyFoodWaiterApp());
}

class ServeMyFoodWaiterApp extends StatefulWidget {
  const ServeMyFoodWaiterApp({super.key});

  @override
  State<ServeMyFoodWaiterApp> createState() => _ServeMyFoodWaiterAppState();
}

class _ServeMyFoodWaiterAppState extends State<ServeMyFoodWaiterApp> {
  final ApiService _api = ApiService();
  bool _darkMode = false;
  bool _ready = false;

  @override
  void initState() {
    super.initState();
    _api.loadSession().then((_) {
      if (mounted) setState(() => _ready = true);
    });
  }

  @override
  Widget build(BuildContext context) {
    if (!_ready) {
      return const MaterialApp(home: Scaffold(body: Center(child: CircularProgressIndicator())));
    }
    return MaterialApp(
      title: 'ServeMyFood Waiter',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      themeMode: _darkMode ? ThemeMode.dark : ThemeMode.light,
      home: _api.isLoggedIn
          ? WaiterHomeShell(
              api: _api,
              darkMode: _darkMode,
              onToggleDarkMode: () => setState(() => _darkMode = !_darkMode),
              onLoggedOut: () => setState(() {}),
            )
          : LoginScreen(
              api: _api,
              onLoggedIn: () => setState(() {}),
            ),
    );
  }
}

class LoginScreen extends StatefulWidget {
  final ApiService api;
  final VoidCallback onLoggedIn;

  const LoginScreen({super.key, required this.api, required this.onLoggedIn});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _loading = false;
  bool _obscure = true;
  String? _error;

  Future<void> _submit() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await widget.api.login(_emailCtrl.text.trim(), _passCtrl.text);
      widget.onLoggedIn();
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.primaryNavy,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(
              children: [
                Container(
                  width: 72,
                  height: 72,
                  decoration: BoxDecoration(
                    color: AppColors.brandOrange,
                    borderRadius: BorderRadius.circular(20),
                    boxShadow: [
                      BoxShadow(
                        color: AppColors.brandOrange.withValues(alpha: 0.35),
                        blurRadius: 18,
                        offset: const Offset(0, 6),
                      ),
                    ],
                  ),
                  child: const Icon(Icons.restaurant_menu_rounded, color: AppColors.primaryNavy, size: 38),
                ),
                const SizedBox(height: 16),
                const Text(
                  'ServeMyFood',
                  style: TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 4),
                const Text(
                  'Waiter & Floor Staff POS',
                  style: TextStyle(color: Color(0xFFCBD5E1), fontSize: 14, fontWeight: FontWeight.w500),
                ),
                const SizedBox(height: 24),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(22),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('Staff Sign In', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                        const SizedBox(height: 16),
                        TextField(
                          controller: _emailCtrl,
                          keyboardType: TextInputType.emailAddress,
                          decoration: const InputDecoration(
                            labelText: 'Email Address',
                            prefixIcon: Icon(Icons.email_outlined),
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: 14),
                        TextField(
                          controller: _passCtrl,
                          obscureText: _obscure,
                          decoration: InputDecoration(
                            labelText: 'Password',
                            prefixIcon: const Icon(Icons.lock_outline_rounded),
                            border: const OutlineInputBorder(),
                            suffixIcon: IconButton(
                              icon: Icon(_obscure ? Icons.visibility : Icons.visibility_off),
                              onPressed: () => setState(() => _obscure = !_obscure),
                            ),
                          ),
                        ),
                        if (_error != null) ...[
                          const SizedBox(height: 12),
                          Container(
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: AppColors.error.withValues(alpha: 0.1),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Row(
                              children: [
                                const Icon(Icons.error_outline, color: AppColors.error, size: 18),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(_error!, style: const TextStyle(color: AppColors.error, fontSize: 13)),
                                ),
                              ],
                            ),
                          ),
                        ],
                        const SizedBox(height: 18),
                        SizedBox(
                          width: double.infinity,
                          height: 52,
                          child: FilledButton(
                            onPressed: _loading ? null : _submit,
                            style: FilledButton.styleFrom(
                              backgroundColor: AppColors.brandOrange,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                            ),
                            child: _loading
                                ? const SizedBox(
                                    width: 22,
                                    height: 22,
                                    child: CircularProgressIndicator(color: AppColors.primaryNavy, strokeWidth: 2.5),
                                  )
                                : const Text(
                                    'Sign In',
                                    style: TextStyle(color: AppColors.primaryNavy, fontSize: 16, fontWeight: FontWeight.w800),
                                  ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class WaiterHomeShell extends StatefulWidget {
  final ApiService api;
  final bool darkMode;
  final VoidCallback onToggleDarkMode;
  final VoidCallback onLoggedOut;

  const WaiterHomeShell({
    super.key,
    required this.api,
    required this.darkMode,
    required this.onToggleDarkMode,
    required this.onLoggedOut,
  });

  @override
  State<WaiterHomeShell> createState() => _WaiterHomeShellState();
}

class _WaiterHomeShellState extends State<WaiterHomeShell> {
  int _tabIndex = 0;
  String _subPage = 'dashboard'; // dashboard | tables | live
  bool _soundEnabled = true;
  bool _isOnline = true;
  bool _tamil = false;

  Map<String, dynamic> _summary = {};
  List<dynamic> _tables = [];
  List<dynamic> _orders = [];
  List<dynamic> _requests = [];
  Timer? _poller;

  @override
  void initState() {
    super.initState();
    _refresh();
    _poller = Timer.periodic(const Duration(seconds: 5), (_) => _refresh());
  }

  @override
  void dispose() {
    _poller?.cancel();
    super.dispose();
  }

  Future<void> _refresh() async {
    try {
      final results = await Future.wait([
        widget.api.getSummary(),
        widget.api.getTables(),
        widget.api.getOrders(),
        widget.api.getRequests(),
      ]);
      if (!mounted) return;
      setState(() {
        _isOnline = true;
        _summary = results[0] as Map<String, dynamic>;
        _tables = results[1] as List<dynamic>;
        _orders = results[2] as List<dynamic>;
        _requests = results[3] as List<dynamic>;
      });
    } catch (_) {
      if (mounted) setState(() => _isOnline = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final readyOrders = _orders.where((o) => o['status'] == 'READY').toList();

    return PopScope(
      canPop: _tabIndex == 0 && _subPage == 'dashboard',
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) {
          setState(() {
            if (_subPage != 'dashboard') {
              _subPage = 'dashboard';
            } else {
              _tabIndex = 0;
            }
          });
        }
      },
      child: Scaffold(
        body: Column(
          children: [
            WaiterAppHeader(
              restaurantName: widget.api.restaurantName ?? 'ServeMyFood',
              role: widget.api.role ?? 'WAITER',
              isOnline: _isOnline,
              soundEnabled: _soundEnabled,
              onToggleSound: () => setState(() => _soundEnabled = !_soundEnabled),
            ),
            Expanded(
              child: RefreshIndicator(
                onRefresh: _refresh,
                child: _buildBody(readyOrders),
              ),
            ),
          ],
        ),
        bottomNavigationBar: WaiterBottomNavigation(
          currentIndex: _tabIndex,
          readyBadge: readyOrders.length,
          requestBadge: _requests.length,
          onTap: (idx) => setState(() {
            _tabIndex = idx;
            if (idx == 0) _subPage = 'dashboard';
          }),
        ),
      ),
    );
  }

  Widget _buildBody(List<dynamic> readyOrders) {
    if (_tabIndex == 0) {
      if (_subPage == 'tables') {
        return Column(
          children: [
            WaiterPageHeader(
              title: 'Tables',
              onBack: () => setState(() => _subPage = 'dashboard'),
            ),
            Expanded(
              child: _tables.isEmpty
                  ? const EmptyStateWidget(
                      icon: Icons.table_restaurant_rounded,
                      title: 'No tables configured',
                      subtitle: 'No tables configured for this branch yet.',
                    )
                  : GridView.builder(
                      padding: const EdgeInsets.all(16),
                      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: 3,
                        mainAxisSpacing: 10,
                        crossAxisSpacing: 10,
                        childAspectRatio: 0.95,
                      ),
                      itemCount: _tables.length,
                      itemBuilder: (_, i) {
                        final t = _tables[i] as Map<String, dynamic>;
                        return TableStatusCard(
                          label: (t['label'] ?? 'T').toString(),
                          status: (t['status'] ?? 'AVAILABLE').toString(),
                          capacity: (t['capacity'] as int?) ?? 4,
                          onTap: () {},
                        );
                      },
                    ),
            ),
          ],
        );
      }

      if (_subPage == 'live') {
        return Column(
          children: [
            WaiterPageHeader(
              title: 'Live Orders',
              onBack: () => setState(() => _subPage = 'dashboard'),
            ),
            Expanded(
              child: _orders.isEmpty
                  ? const EmptyStateWidget(
                      icon: Icons.receipt_long_rounded,
                      title: 'No live orders',
                      subtitle: 'Orders sent to the kitchen appear here.',
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: _orders.length,
                      itemBuilder: (_, i) {
                        final o = _orders[i] as Map<String, dynamic>;
                        final items = (o['items'] as List?) ?? [];
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: LiveOrderCard(
                            orderNumber: (o['order_number'] ?? '#').toString(),
                            tableLabel: (o['table_label'] ?? 'Counter').toString(),
                            itemCount: items.length,
                            status: (o['status'] ?? 'PLACED').toString(),
                          ),
                        );
                      },
                    ),
            ),
          ],
        );
      }

      return ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Hello, ${widget.api.userName ?? 'Staff'}',
                    style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800),
                  ),
                  Text(
                    _isOnline ? 'Synced • Live updates active' : 'Offline • Retrying sync',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: _isOnline ? AppColors.success : AppColors.warning,
                    ),
                  ),
                ],
              ),
              IconButton(
                onPressed: _refresh,
                icon: const Icon(Icons.sync_rounded),
                tooltip: 'Sync now',
                style: IconButton.styleFrom(
                  backgroundColor: Theme.of(context).cardColor,
                  side: const BorderSide(color: AppColors.border),
                ),
              ),
            ],
          ),
          if (readyOrders.isNotEmpty || _requests.isNotEmpty) ...[
            const SizedBox(height: 12),
            Card(
              color: AppColors.brandOrange.withValues(alpha: 0.12),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
                side: BorderSide(color: AppColors.brandOrange.withValues(alpha: 0.4)),
              ),
              child: ListTile(
                leading: const Icon(Icons.notifications_active_rounded, color: AppColors.brandOrange),
                title: Text(
                  '${readyOrders.length} Ready to Serve • ${_requests.length} Guest Requests',
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                ),
                subtitle: const Text('Tap to view and serve immediately', style: TextStyle(fontSize: 12)),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: () => setState(() => _tabIndex = readyOrders.isNotEmpty ? 1 : 2),
              ),
            ),
          ],
          const SizedBox(height: 14),
          GridView.count(
            crossAxisCount: 2,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            childAspectRatio: 1.5,
            children: [
              DashboardStatCard(
                label: 'Total Tables',
                value: '${_summary['total_tables'] ?? 0}',
                icon: Icons.grid_view_rounded,
                accentColor: AppColors.primaryNavy,
                onTap: () => setState(() => _subPage = 'tables'),
              ),
              DashboardStatCard(
                label: 'Available',
                value: '${_summary['available_tables'] ?? 0}',
                icon: Icons.check_circle_outline_rounded,
                accentColor: AppColors.success,
                onTap: () => setState(() => _subPage = 'tables'),
              ),
              DashboardStatCard(
                label: 'Occupied',
                value: '${_summary['occupied_tables'] ?? 0}',
                icon: Icons.people_outline_rounded,
                accentColor: AppColors.brandOrange,
                onTap: () => setState(() => _subPage = 'tables'),
              ),
              DashboardStatCard(
                label: 'Active Orders',
                value: '${_summary['active_orders'] ?? 0}',
                icon: Icons.receipt_long_rounded,
                accentColor: AppColors.newBlue,
                onTap: () => setState(() => _subPage = 'live'),
              ),
              DashboardStatCard(
                label: 'Ready to Serve',
                value: '${_summary['ready_orders'] ?? 0}',
                icon: Icons.notifications_active_rounded,
                accentColor: AppColors.success,
                onTap: () => setState(() => _tabIndex = 1),
              ),
              DashboardStatCard(
                label: 'Pending Requests',
                value: '${_summary['pending_guest_requests'] ?? 0}',
                icon: Icons.front_hand_rounded,
                accentColor: AppColors.warning,
                onTap: () => setState(() => _tabIndex = 2),
              ),
            ],
          ),
          const SizedBox(height: 16),
          GridView.count(
            crossAxisCount: 3,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            children: [
              QuickActionCard(
                label: 'Open Tables',
                icon: Icons.table_restaurant_rounded,
                onTap: () => setState(() => _subPage = 'tables'),
              ),
              QuickActionCard(
                label: 'New Order',
                icon: Icons.add_circle_outline_rounded,
                highlighted: true,
                onTap: () => setState(() => _subPage = 'tables'),
              ),
              QuickActionCard(
                label: 'Live Orders',
                icon: Icons.receipt_long_rounded,
                onTap: () => setState(() => _subPage = 'live'),
              ),
              QuickActionCard(
                label: 'Ready to Serve',
                icon: Icons.check_circle_rounded,
                onTap: () => setState(() => _tabIndex = 1),
              ),
              QuickActionCard(
                label: 'Guest Requests',
                icon: Icons.front_hand_rounded,
                onTap: () => setState(() => _tabIndex = 2),
              ),
              QuickActionCard(
                label: 'Menu',
                icon: Icons.restaurant_menu_rounded,
                onTap: () => setState(() => _subPage = 'tables'),
              ),
            ],
          ),
        ],
      );
    }

    if (_tabIndex == 1) {
      return readyOrders.isEmpty
          ? const EmptyStateWidget(
              icon: Icons.notifications_none_rounded,
              title: 'No orders ready',
              subtitle: 'Kitchen-ready orders will appear here.',
            )
          : ListView.builder(
              padding: const EdgeInsets.all(16),
              itemCount: readyOrders.length,
              itemBuilder: (_, i) {
                final o = readyOrders[i] as Map<String, dynamic>;
                final items = (o['items'] as List?) ?? [];
                return Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: ReadyOrderCard(
                    orderNumber: (o['order_number'] ?? '#').toString(),
                    tableLabel: (o['table_label'] ?? 'Counter').toString(),
                    itemCount: items.length,
                    onServe: () async {
                      await widget.api.serveOrder(o['id'].toString());
                      await _refresh();
                    },
                  ),
                );
              },
            );
    }

    if (_tabIndex == 2) {
      return _requests.isEmpty
          ? const EmptyStateWidget(
              icon: Icons.front_hand_outlined,
              title: 'No pending requests',
              subtitle: 'Guest calls for waiter, water, or bill appear here.',
            )
          : ListView.builder(
              padding: const EdgeInsets.all(16),
              itemCount: _requests.length,
              itemBuilder: (_, i) {
                final r = _requests[i] as Map<String, dynamic>;
                return Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: GuestRequestCard(
                    tableLabel: (r['table_label'] ?? 'Table').toString(),
                    requestType: (r['request_type'] ?? 'WAITER').toString(),
                    status: (r['status'] ?? 'PENDING').toString(),
                    onAcknowledge: () async {
                      await widget.api.acknowledgeRequest(r['id'].toString());
                      await _refresh();
                    },
                    onComplete: () async {
                      await widget.api.completeRequest(r['id'].toString());
                      await _refresh();
                    },
                  ),
                );
              },
            );
    }

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Text('All Options', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
        const SizedBox(height: 12),
        Card(
          child: Column(
            children: [
              SwitchListTile(
                title: const Text('Sound Alerts'),
                value: _soundEnabled,
                onChanged: (v) => setState(() => _soundEnabled = v),
              ),
              SwitchListTile(
                title: const Text('Dark Theme'),
                value: widget.darkMode,
                onChanged: (_) => widget.onToggleDarkMode(),
              ),
              ListTile(
                title: const Text('Language'),
                trailing: Text(_tamil ? 'தமிழ்' : 'English'),
                onTap: () => setState(() => _tamil = !_tamil),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        SizedBox(
          height: 52,
          child: OutlinedButton.icon(
            onPressed: () async {
              await widget.api.logout();
              widget.onLoggedOut();
            },
            icon: const Icon(Icons.logout_rounded, color: AppColors.error),
            label: const Text('Sign Out', style: TextStyle(color: AppColors.error, fontWeight: FontWeight.w700)),
          ),
        ),
      ],
    );
  }
}
