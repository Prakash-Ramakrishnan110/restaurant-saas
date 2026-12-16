import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'services/api_service.dart';
import 'services/notification_service.dart';
import 'theme/app_theme.dart';
import 'widgets/waiter_widgets.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.light,
      statusBarBrightness: Brightness.dark,
    ),
  );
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
      home: !_api.isLoggedIn
          ? LoginScreen(
              api: _api,
              onLoggedIn: () => setState(() {}),
            )
          : _api.mustChangePassword
              ? ChangePasswordScreen(
                  api: _api,
                  forced: true,
                  onDone: () => setState(() {}),
                )
              : WaiterHomeShell(
                  api: _api,
                  darkMode: _darkMode,
                  onToggleDarkMode: () => setState(() => _darkMode = !_darkMode),
                  onLoggedOut: () => setState(() {}),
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
  String _subPage = 'dashboard'; // dashboard | tables | live | new_order | menu
  bool _soundEnabled = true;
  bool _isOnline = true;
  bool _tamil = false;

  Map<String, dynamic> _summary = {};
  List<dynamic> _tables = [];
  List<dynamic> _orders = [];
  List<dynamic> _requests = [];
  List<dynamic> _menuItems = [];
  String? _selectedTableId;
  final Map<String, int> _cart = {};
  final Map<String, String> _cartNotes = {};
  String _menuSearch = '';
  String _unpaidFilter = 'ALL'; // ALL | QR | WAITER
  bool _submittingOrder = false;
  int _lastReadyCount = 0;
  int _lastRequestCount = 0;
  int _offlineQueueCount = 0;
  Timer? _poller;

  @override
  void initState() {
    super.initState();
    NotificationService.init();
    _refresh();
    _poller = Timer.periodic(const Duration(seconds: 5), (_) => _refresh());
  }

  @override
  void dispose() {
    _poller?.cancel();
    super.dispose();
  }

  Future<void> _refresh() async {
    bool anySuccess = false;
    try {
      final sum = await widget.api.getSummary();
      anySuccess = true;
      if (mounted) setState(() => _summary = sum);
    } catch (_) {}
    try {
      final tbl = await widget.api.getTables();
      anySuccess = true;
      if (mounted) setState(() => _tables = tbl);
    } catch (_) {}
    try {
      final ord = await widget.api.getOrders();
      anySuccess = true;
      final readyCount = ord.where((o) => o['status'] == 'READY').length;
      if (readyCount > _lastReadyCount && _soundEnabled && mounted) {
        final readyOrder = ord.firstWhere((o) => o['status'] == 'READY', orElse: () => {});
        final target = (readyOrder['table_label'] ?? 'Counter').toString();
        final msg = _tamil ? '$target ஆர்டர் தயாராக உள்ளது' : 'Order ready for $target';
        SystemSound.play(SystemSoundType.alert);
        HapticFeedback.heavyImpact();
        NotificationService.showAlert(
          id: 101,
          title: 'Order Ready to Serve',
          body: msg,
          tamil: _tamil,
        );
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(msg), backgroundColor: AppColors.success),
        );
      }
      _lastReadyCount = readyCount;
      if (mounted) setState(() => _orders = ord);
    } catch (_) {}
    try {
      final req = await widget.api.getRequests();
      anySuccess = true;
      if (req.length > _lastRequestCount && _soundEnabled && mounted) {
        final latestReq = req.isNotEmpty ? req.first as Map<String, dynamic> : {};
        final target = (latestReq['table_label'] ?? 'Table').toString();
        final msg = _tamil ? '$target புதிய கோரிக்கை' : 'New guest request for $target';
        SystemSound.play(SystemSoundType.alert);
        HapticFeedback.heavyImpact();
        NotificationService.showAlert(
          id: 102,
          title: 'New Guest Request',
          body: msg,
          tamil: _tamil,
        );
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(msg), backgroundColor: AppColors.brandOrange),
        );
      }
      _lastRequestCount = req.length;
      if (mounted) setState(() => _requests = req);
    } catch (_) {}
    try {
      final menu = await widget.api.getMenuItems();
      anySuccess = true;
      if (mounted) setState(() => _menuItems = menu);
    } catch (_) {}
    if (widget.api.sessionExpired && mounted) {
      widget.onLoggedOut();
      return;
    }
    if (anySuccess) {
      await widget.api.syncOfflineQueue();
    }
    final qCount = await widget.api.getOfflineQueueCount();
    if (mounted) {
      setState(() {
        _isOnline = anySuccess;
        _offlineQueueCount = qCount;
      });
    }
  }

  bool _isOrderFromQr(Map<String, dynamic> o) {
    if (o['is_qr_order'] == true) return true;
    final src = (o['source'] ?? o['order_source'] ?? '').toString().toUpperCase();
    return src == 'QR';
  }

  String? _resolveTableIdForOrder(Map<String, dynamic> o) {
    final direct = o['table_id']?.toString();
    if (direct != null && direct.isNotEmpty) return direct;
    final rawLabel = (o['table_label'] ?? '').toString().trim();
    if (rawLabel.isEmpty) return null;
    final normalized = rawLabel.replaceFirst(RegExp(r'^Table\s+', caseSensitive: false), '').trim().toLowerCase();
    for (final t in _tables) {
      final tm = t as Map<String, dynamic>;
      final tLabel = (tm['label'] ?? '').toString().trim().toLowerCase();
      if (tLabel == rawLabel.toLowerCase() || tLabel == normalized) {
        final id = tm['id']?.toString();
        if (id != null && id.isNotEmpty) return id;
      }
    }
    return null;
  }

  Future<void> _openBillSheetForTable(
    String tableId,
    String tableLabel, {
    Map<String, dynamic>? order,
  }) async {
    final qrData = await widget.api.getTableUpiQr(tableId);
    if (!mounted) return;
    final sessionId = (qrData?['session_id'] ?? order?['table_session_id'] ?? '').toString();
    Map<String, dynamic>? billData;
    if (sessionId.isNotEmpty) {
      billData = await widget.api.getSessionBill(sessionId);
      if (!mounted) return;
    }

    final totalPaise = (billData?['total_paise'] as int?) ??
        (qrData?['amount_paise'] as int?) ??
        (order?['total_paise'] as int?) ??
        0;
    final subtotalPaise = (billData?['subtotal_paise'] as int?) ?? totalPaise;
    final taxPaise = (billData?['tax_paise'] as int?) ?? 0;
    final upiEnabled = qrData?['upi_enabled'] == true && (qrData?['upi_uri'] ?? '').toString().isNotEmpty;
    final items = (billData?['items'] as List?) ?? (order?['items'] as List?) ?? [];

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text(
                    'Bill • $tableLabel',
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                  ),
                ),
                Text(
                  '₹${(totalPaise / 100).toStringAsFixed(2)}',
                  style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: AppColors.primaryNavy),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              'Subtotal ₹${(subtotalPaise / 100).toStringAsFixed(2)} • Tax ₹${(taxPaise / 100).toStringAsFixed(2)}',
              style: const TextStyle(color: AppColors.secondaryText, fontSize: 13, fontWeight: FontWeight.w600),
            ),
            if (items.isNotEmpty) ...[
              const SizedBox(height: 12),
              ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 180),
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: items.length,
                  separatorBuilder: (_, __) => const Divider(height: 12),
                  itemBuilder: (_, idx) {
                    final item = items[idx] as Map<String, dynamic>;
                    final name = (item['item_name'] ?? item['menu_item_name'] ?? item['name'] ?? 'Item').toString();
                    final qty = item['quantity'] ?? 1;
                    final linePaise = (item['subtotal_paise'] as int?) ?? 0;
                    return Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            '${qty}x $name',
                            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                          ),
                        ),
                        if (linePaise > 0)
                          Text(
                            '₹${(linePaise / 100).toStringAsFixed(2)}',
                            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                          ),
                      ],
                    );
                  },
                ),
              ),
            ],
            const SizedBox(height: 16),
            if (upiEnabled) ...[
              SizedBox(
                width: double.infinity,
                height: 48,
                child: FilledButton.icon(
                  onPressed: () {
                    Navigator.pop(ctx);
                    _openUpiQrForTable(tableId, tableLabel);
                  },
                  style: FilledButton.styleFrom(backgroundColor: AppColors.brandOrange),
                  icon: const Icon(Icons.qr_code_2_rounded, color: AppColors.primaryNavy),
                  label: const Text(
                    'Show UPI QR & Confirm Paid',
                    style: TextStyle(color: AppColors.primaryNavy, fontWeight: FontWeight.w700),
                  ),
                ),
              ),
              const SizedBox(height: 10),
            ],
            SizedBox(
              width: double.infinity,
              height: 48,
              child: OutlinedButton.icon(
                onPressed: () {
                  Navigator.pop(ctx);
                  _requestBillForTable(tableId, tableLabel);
                },
                icon: const Icon(Icons.print_rounded),
                label: const Text('Send to Cashier (Cash / Print Bill)'),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _requestBillForTable(String tableId, String tableLabel) async {
    try {
      await widget.api.requestBill(tableId, tableLabel);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Bill requested for $tableLabel')),
      );
      await _refresh();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  void _openUnpaidOrderOptions(Map<String, dynamic> o) {
    final isQr = _isOrderFromQr(o);
    final totalPaise = (o['total_paise'] as int?) ?? 0;
    final tableLabel = (o['table_label'] ?? 'Token #${o['token_number'] ?? '--'}').toString();
    final tableId = _resolveTableIdForOrder(o);
    final items = (o['items'] as List?) ?? [];

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text(
                    tableLabel,
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                  ),
                ),
                StatusBadge(
                  label: isQr ? 'QR Order' : 'Waiter Order',
                  color: isQr ? AppColors.reservedPurple : AppColors.brandOrange,
                ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              '${o['order_number'] ?? '#'} • ₹${(totalPaise / 100).toStringAsFixed(2)} • Unpaid',
              style: const TextStyle(color: AppColors.secondaryText, fontSize: 13, fontWeight: FontWeight.w600),
            ),
            if (items.isNotEmpty) ...[
              const SizedBox(height: 12),
              ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 180),
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: items.length,
                  separatorBuilder: (_, __) => const Divider(height: 12),
                  itemBuilder: (_, idx) {
                    final item = items[idx] as Map<String, dynamic>;
                    final name = (item['item_name'] ?? item['menu_item_name'] ?? item['name'] ?? 'Item').toString();
                    final qty = item['quantity'] ?? 1;
                    return Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            '${qty}x $name',
                            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                          ),
                        ),
                      ],
                    );
                  },
                ),
              ),
            ],
            const SizedBox(height: 16),
            if (tableId != null && tableId.isNotEmpty) ...[
              SizedBox(
                width: double.infinity,
                height: 48,
                child: FilledButton.icon(
                  onPressed: () {
                    Navigator.pop(ctx);
                    _openUpiQrForTable(tableId, tableLabel);
                  },
                  style: FilledButton.styleFrom(backgroundColor: AppColors.brandOrange),
                  icon: const Icon(Icons.qr_code_2_rounded, color: AppColors.primaryNavy),
                  label: const Text(
                    'Show UPI QR',
                    style: TextStyle(color: AppColors.primaryNavy, fontWeight: FontWeight.w700),
                  ),
                ),
              ),
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                height: 48,
                child: OutlinedButton.icon(
                  onPressed: () {
                    Navigator.pop(ctx);
                    _requestBillForTable(tableId, tableLabel);
                  },
                  icon: const Icon(Icons.receipt_long_rounded),
                  label: const Text('Request Bill'),
                ),
              ),
            ] else ...[
              SizedBox(
                width: double.infinity,
                height: 48,
                child: FilledButton.icon(
                  onPressed: () {
                    Navigator.pop(ctx);
                    _openUpiQrForOrder(o);
                  },
                  style: FilledButton.styleFrom(backgroundColor: AppColors.brandOrange),
                  icon: const Icon(Icons.qr_code_2_rounded, color: AppColors.primaryNavy),
                  label: const Text(
                    'Show UPI QR',
                    style: TextStyle(color: AppColors.primaryNavy, fontWeight: FontWeight.w700),
                  ),
                ),
              ),
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                height: 48,
                child: OutlinedButton.icon(
                  onPressed: () {
                    Navigator.pop(ctx);
                    _confirmCashForOrder(o);
                  },
                  icon: const Icon(Icons.payments_rounded),
                  label: const Text('Collect Hand Cash'),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Future<void> _confirmCashForOrder(Map<String, dynamic> o) async {
    final orderId = (o['id'] ?? '').toString();
    if (orderId.isEmpty) return;
    final totalPaise = (o['total_paise'] as int?) ?? 0;
    final label = (o['table_label'] ?? 'Token #${o['token_number'] ?? '--'}').toString();
    final phoneCtrl = TextEditingController(text: (o['guest_phone'] ?? '').toString());
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dCtx) => AlertDialog(
        title: Text('Cash Received • $label'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '₹${(totalPaise / 100).toStringAsFixed(2)}',
              style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w900, color: AppColors.primaryNavy),
            ),
            const SizedBox(height: 6),
            const Text('Confirm Hand Cash received? This will pass the order to Kitchen & Token TV.'),
            const SizedBox(height: 12),
            TextField(
              controller: phoneCtrl,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(
                labelText: 'Customer WhatsApp (optional)',
                border: OutlineInputBorder(),
                isDense: true,
              ),
            ),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dCtx, false), child: const Text('Cancel')),
          FilledButton(
            onPressed: () => Navigator.pop(dCtx, true),
            style: FilledButton.styleFrom(backgroundColor: AppColors.success),
            child: const Text('Confirm Cash Paid'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      final waSent = await widget.api.settleOrder(
        orderId,
        'CASH',
        totalPaise,
        whatsappPhone: phoneCtrl.text,
      );
      if (!mounted) return;
      await _refresh();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            waSent
                ? 'Cash Paid ($label) • Sent to Kitchen & WhatsApp bill delivered!'
                : 'Cash Paid ($label) • Sent to Kitchen & Token TV!',
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _openUpiQrForOrder(Map<String, dynamic> o) async {
    final orderId = (o['id'] ?? '').toString();
    if (orderId.isEmpty) return;
    final label = (o['table_label'] ?? 'Token #${o['token_number'] ?? '--'}').toString();
    final qrData = await widget.api.getOrderUpiQr(orderId);
    if (!mounted) return;
    if (qrData == null || qrData['upi_enabled'] != true || (qrData['upi_uri'] ?? '').toString().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Business UPI QR is not enabled for this branch.')),
      );
      return;
    }
    final refCtrl = TextEditingController();
    final phoneCtrl = TextEditingController(text: (qrData['customer_phone'] ?? '').toString());
    final amtPaise = (qrData['amount_paise'] as int?) ?? 0;
    final reqRef = qrData['require_upi_reference'] == true;
    showDialog(
      context: context,
      builder: (qCtx) => Dialog(
        backgroundColor: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        clipBehavior: Clip.antiAlias,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: double.infinity,
              color: AppColors.primaryNavy,
              padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
              child: Row(
                children: [
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      color: AppColors.brandOrange,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: const Icon(Icons.qr_code_2_rounded, color: AppColors.primaryNavy, size: 20),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'BharatUPI Pay',
                          style: TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800),
                        ),
                        Text(
                          '${qrData['label'] ?? label}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 18),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    '₹${(amtPaise / 100).toStringAsFixed(2)}',
                    style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900, color: AppColors.primaryNavy),
                  ),
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: const Color(0xFFE2E8F0)),
                    ),
                    child: QrImageView(
                      data: qrData['upi_uri'].toString(),
                      version: QrVersions.auto,
                      size: 190,
                      backgroundColor: Colors.white,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    '${qrData['upi_vpa'] ?? ''}',
                    style: const TextStyle(fontSize: 12, color: AppColors.secondaryText, fontWeight: FontWeight.w600),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: refCtrl,
                    decoration: InputDecoration(
                      labelText: reqRef ? 'UPI Ref / UTR (Required)' : 'UPI Ref (optional)',
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: phoneCtrl,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Customer WhatsApp (optional)',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 14),
                  Row(
                    children: [
                      Expanded(
                        child: TextButton(
                          onPressed: () => Navigator.pop(qCtx),
                          child: const Text('Close'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        flex: 2,
                        child: FilledButton(
                          style: FilledButton.styleFrom(backgroundColor: AppColors.success),
                          onPressed: () async {
                            if (reqRef && refCtrl.text.trim().isEmpty) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(content: Text('Please enter UPI Reference / UTR.')),
                              );
                              return;
                            }
                            try {
                              final waSent = await widget.api.settleOrder(
                                orderId,
                                'UPI',
                                amtPaise,
                                reference: refCtrl.text,
                                whatsappPhone: phoneCtrl.text,
                              );
                              if (!mounted) return;
                              Navigator.pop(qCtx);
                              await _refresh();
                              if (!mounted) return;
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(
                                    waSent
                                        ? 'UPI Paid ($label) • Sent to Kitchen & WhatsApp bill delivered!'
                                        : 'UPI Paid ($label) • Sent to Kitchen & Token TV!',
                                  ),
                                ),
                              );
                            } catch (e) {
                              if (!mounted) return;
                              ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
                            }
                          },
                          child: const Text('Confirm Paid'),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _openUpiQrForTable(String tableId, String tableLabel) async {
    final qrData = await widget.api.getTableUpiQr(tableId);
    if (!mounted) return;
    if (qrData == null || qrData['upi_enabled'] != true || (qrData['upi_uri'] ?? '').toString().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Business UPI QR is not enabled for this branch.')),
      );
      return;
    }
    final refCtrl = TextEditingController();
    final phoneCtrl = TextEditingController(
      text: (qrData['customer_phone'] ?? '').toString(),
    );
    final amtPaise = (qrData['amount_paise'] as int?) ?? 0;
    final reqRef = qrData['require_upi_reference'] == true;
    showDialog(
      context: context,
      builder: (qCtx) => Dialog(
        backgroundColor: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        clipBehavior: Clip.antiAlias,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: double.infinity,
              color: AppColors.primaryNavy,
              padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
              child: Row(
                children: [
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      color: AppColors.brandOrange,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: const Icon(Icons.qr_code_2_rounded, color: AppColors.primaryNavy, size: 20),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'BharatUPI Pay',
                          style: TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800),
                        ),
                        Text(
                          '${qrData['label'] ?? tableLabel}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    '₹${(amtPaise / 100).toStringAsFixed(2)}',
                    style: const TextStyle(
                      fontSize: 28,
                      fontWeight: FontWeight.w900,
                      color: AppColors.primaryNavy,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: AppColors.border, width: 1.5),
                    ),
                    child: QrImageView(data: qrData['upi_uri'].toString(), size: 185),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Scan with GPay, PhonePe, Paytm, BHIM',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.secondaryText),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    '${qrData['upi_id']}',
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.primaryText),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: refCtrl,
                    decoration: InputDecoration(
                      labelText: reqRef ? '12-digit UPI Ref *' : 'UPI Ref (optional)',
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: phoneCtrl,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Guest WhatsApp (auto-send bill)',
                      hintText: '10-digit mobile (optional)',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 14),
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: FilledButton(
                      onPressed: () async {
                        try {
                          final waSent = await widget.api.settleTableUpi(
                            qrData['session_id'].toString(),
                            amtPaise,
                            refCtrl.text,
                            whatsappPhone: phoneCtrl.text,
                          );
                          if (!mounted) return;
                          Navigator.pop(qCtx);
                          await _refresh();
                          if (!mounted) return;
                          showDialog(
                            context: context,
                            builder: (pCtx) => Dialog(
                              backgroundColor: Colors.white,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
                              child: Padding(
                                padding: const EdgeInsets.all(24),
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    const Icon(Icons.check_circle_rounded, color: AppColors.success, size: 58),
                                    const SizedBox(height: 12),
                                    const Text(
                                      'Payment Completed',
                                      style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: AppColors.primaryNavy),
                                    ),
                                    const SizedBox(height: 6),
                                    Text(
                                      '₹${(amtPaise / 100).toStringAsFixed(2)} received via UPI\n${qrData['label'] ?? tableLabel} is now free${waSent ? '\nWhatsApp bill sent!' : ''}',
                                      textAlign: TextAlign.center,
                                      style: const TextStyle(color: AppColors.secondaryText, fontSize: 13),
                                    ),
                                    const SizedBox(height: 18),
                                    SizedBox(
                                      width: double.infinity,
                                      height: 46,
                                      child: FilledButton(
                                        onPressed: () => Navigator.pop(pCtx),
                                        style: FilledButton.styleFrom(backgroundColor: AppColors.brandOrange),
                                        child: const Text(
                                          'Done',
                                          style: TextStyle(color: AppColors.primaryNavy, fontWeight: FontWeight.w800),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          );
                        } catch (e) {
                          if (!mounted) return;
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(content: Text(e.toString()), backgroundColor: AppColors.error),
                          );
                        }
                      },
                      style: FilledButton.styleFrom(
                        backgroundColor: AppColors.success,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      child: const Text('Confirm Paid', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                    ),
                  ),
                  TextButton(
                    onPressed: () => Navigator.pop(qCtx),
                    child: const Text('Close'),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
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
                      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: MediaQuery.of(context).size.width > 600 ? 3 : 2,
                        mainAxisSpacing: 12,
                        crossAxisSpacing: 12,
                        mainAxisExtent: 120,
                      ),
                      itemCount: _tables.length,
                      itemBuilder: (_, i) {
                        final t = _tables[i] as Map<String, dynamic>;
                        return TableStatusCard(
                          label: (t['label'] ?? 'T').toString(),
                          status: (t['status'] ?? 'AVAILABLE').toString(),
                          capacity: (t['capacity'] as int?) ?? 4,
                          onTap: () {
                            int guestCount = 2;
                            final isAvailable = (t['status'] ?? 'AVAILABLE').toString().toUpperCase() == 'AVAILABLE';
                            final otherAvailable = _tables
                                .where((x) => x['id'] != t['id'] && (x['status'] ?? '').toString().toUpperCase() == 'AVAILABLE')
                                .toList();
                            showModalBottomSheet(
                              context: context,
                              builder: (ctx) => StatefulBuilder(
                                builder: (ctx, setSheetState) => Padding(
                                  padding: const EdgeInsets.all(20),
                                  child: Column(
                                    mainAxisSize: MainAxisSize.min,
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        (t['label'] ?? 'Table').toString(),
                                        style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                                      ),
                                      const SizedBox(height: 6),
                                      Text('Status: ${t['status'] ?? 'AVAILABLE'} • ${(t['capacity'] as int?) ?? 4} Seats'),
                                      if (isAvailable) ...[
                                        const SizedBox(height: 12),
                                        Row(
                                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                          children: [
                                            const Text('Guests', style: TextStyle(fontWeight: FontWeight.w700)),
                                            Row(
                                              children: [
                                                IconButton(
                                                  icon: const Icon(Icons.remove_circle_outline),
                                                  onPressed: () => setSheetState(() {
                                                    if (guestCount > 1) guestCount--;
                                                  }),
                                                ),
                                                Text('$guestCount', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                                                IconButton(
                                                  icon: const Icon(Icons.add_circle_outline),
                                                  onPressed: () => setSheetState(() {
                                                    if (guestCount < 20) guestCount++;
                                                  }),
                                                ),
                                              ],
                                            ),
                                          ],
                                        ),
                                        SizedBox(
                                          width: double.infinity,
                                          height: 46,
                                          child: OutlinedButton(
                                            onPressed: () async {
                                              Navigator.pop(ctx);
                                              try {
                                                await widget.api.openTableSession(t['id'].toString(), guestCount);
                                                await _refresh();
                                              } catch (e) {
                                                if (!mounted) return;
                                                ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
                                              }
                                            },
                                            child: Text('Open Table ($guestCount Guests)'),
                                          ),
                                        ),
                                      ] else if (otherAvailable.isNotEmpty) ...[
                                        const SizedBox(height: 10),
                                        SizedBox(
                                          width: double.infinity,
                                          height: 46,
                                          child: OutlinedButton.icon(
                                            onPressed: () async {
                                              Navigator.pop(ctx);
                                              final target = otherAvailable.first;
                                              try {
                                                await widget.api.transferTable(t['id'].toString(), target['id'].toString());
                                                if (!mounted) return;
                                                ScaffoldMessenger.of(context).showSnackBar(
                                                  SnackBar(content: Text('Transferred to ${target['label']}')),
                                                );
                                                await _refresh();
                                              } catch (e) {
                                                if (!mounted) return;
                                                ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
                                              }
                                            },
                                            icon: const Icon(Icons.swap_horiz_rounded),
                                            label: Text('Transfer to ${otherAvailable.first['label']}'),
                                          ),
                                        ),
                                      ],
                                      const SizedBox(height: 10),
                                      SizedBox(
                                        width: double.infinity,
                                        height: 48,
                                        child: FilledButton(
                                          onPressed: () {
                                            Navigator.pop(ctx);
                                            setState(() {
                                              _selectedTableId = t['id']?.toString();
                                              _subPage = 'new_order';
                                            });
                                          },
                                          style: FilledButton.styleFrom(backgroundColor: AppColors.brandOrange),
                                          child: const Text(
                                            'New Order for Table',
                                            style: TextStyle(color: AppColors.primaryNavy, fontWeight: FontWeight.w700),
                                          ),
                                        ),
                                      ),
                                      const SizedBox(height: 10),
                                      SizedBox(
                                        width: double.infinity,
                                        height: 48,
                                        child: OutlinedButton.icon(
                                          onPressed: () async {
                                            Navigator.pop(ctx);
                                            try {
                                              await widget.api.requestBill(
                                                t['id'].toString(),
                                                (t['label'] ?? 'Table').toString(),
                                              );
                                              if (!mounted) return;
                                              ScaffoldMessenger.of(context).showSnackBar(
                                                SnackBar(content: Text('Bill requested for ${t['label'] ?? 'Table'}')),
                                              );
                                              await _refresh();
                                            } catch (e) {
                                              if (!mounted) return;
                                              ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
                                            }
                                          },
                                          icon: const Icon(Icons.receipt_long_rounded),
                                          label: const Text('Request Bill'),
                                        ),
                                      ),
                                      if (!isAvailable) ...[
                                        const SizedBox(height: 10),
                                        SizedBox(
                                          width: double.infinity,
                                          height: 48,
                                          child: OutlinedButton.icon(
                                            onPressed: () async {
                                              Navigator.pop(ctx);
                                              final qrData = await widget.api.getTableUpiQr(t['id'].toString());
                                              if (!mounted) return;
                                              if (qrData == null || qrData['upi_enabled'] != true || (qrData['upi_uri'] ?? '').toString().isEmpty) {
                                                ScaffoldMessenger.of(context).showSnackBar(
                                                  const SnackBar(content: Text('Business UPI QR is not enabled for this branch.')),
                                                );
                                                return;
                                              }
                                              final refCtrl = TextEditingController();
                                              final phoneCtrl = TextEditingController(
                                                text: (qrData['customer_phone'] ?? '').toString(),
                                              );
                                              final amtPaise = (qrData['amount_paise'] as int?) ?? 0;
                                              final reqRef = qrData['require_upi_reference'] == true;
                                              showDialog(
                                                context: context,
                                                builder: (qCtx) => Dialog(
                                                  backgroundColor: Colors.white,
                                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
                                                  clipBehavior: Clip.antiAlias,
                                                  child: Column(
                                                    mainAxisSize: MainAxisSize.min,
                                                    children: [
                                                      Container(
                                                        width: double.infinity,
                                                        color: AppColors.primaryNavy,
                                                        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
                                                        child: Row(
                                                          children: [
                                                            Container(
                                                              width: 34,
                                                              height: 34,
                                                              decoration: BoxDecoration(
                                                                color: AppColors.brandOrange,
                                                                borderRadius: BorderRadius.circular(8),
                                                              ),
                                                              child: const Icon(Icons.qr_code_2_rounded, color: AppColors.primaryNavy, size: 20),
                                                            ),
                                                            const SizedBox(width: 10),
                                                            Expanded(
                                                              child: Column(
                                                                crossAxisAlignment: CrossAxisAlignment.start,
                                                                children: [
                                                                  const Text(
                                                                    'BharatUPI Pay',
                                                                    style: TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800),
                                                                  ),
                                                                  Text(
                                                                    '${qrData['label'] ?? t['label']}',
                                                                    maxLines: 1,
                                                                    overflow: TextOverflow.ellipsis,
                                                                    style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12),
                                                                  ),
                                                                ],
                                                              ),
                                                            ),
                                                          ],
                                                        ),
                                                      ),
                                                      Padding(
                                                        padding: const EdgeInsets.all(18),
                                                        child: Column(
                                                          mainAxisSize: MainAxisSize.min,
                                                          children: [
                                                            Text(
                                                              '₹${(amtPaise / 100).toStringAsFixed(2)}',
                                                              style: const TextStyle(
                                                                fontSize: 28,
                                                                fontWeight: FontWeight.w900,
                                                                color: AppColors.primaryNavy,
                                                              ),
                                                            ),
                                                            const SizedBox(height: 10),
                                                            Container(
                                                              padding: const EdgeInsets.all(10),
                                                              decoration: BoxDecoration(
                                                                color: Colors.white,
                                                                borderRadius: BorderRadius.circular(14),
                                                                border: Border.all(color: AppColors.border, width: 1.5),
                                                              ),
                                                              child: QrImageView(data: qrData['upi_uri'].toString(), size: 185),
                                                            ),
                                                            const SizedBox(height: 8),
                                                            const Text(
                                                              'Scan with GPay, PhonePe, Paytm, BHIM',
                                                              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.secondaryText),
                                                            ),
                                                            const SizedBox(height: 2),
                                                            Text(
                                                              '${qrData['upi_id']}',
                                                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.primaryText),
                                                            ),
                                                            const SizedBox(height: 12),
                                                            TextField(
                                                              controller: refCtrl,
                                                              decoration: InputDecoration(
                                                                labelText: reqRef ? '12-digit UPI Ref *' : 'UPI Ref (optional)',
                                                                border: const OutlineInputBorder(),
                                                                isDense: true,
                                                              ),
                                                            ),
                                                            const SizedBox(height: 10),
                                                            TextField(
                                                              controller: phoneCtrl,
                                                              keyboardType: TextInputType.phone,
                                                              decoration: const InputDecoration(
                                                                labelText: 'Guest WhatsApp (auto-send bill)',
                                                                hintText: '10-digit mobile (optional)',
                                                                border: OutlineInputBorder(),
                                                                isDense: true,
                                                              ),
                                                            ),
                                                            const SizedBox(height: 14),
                                                            SizedBox(
                                                              width: double.infinity,
                                                              height: 48,
                                                              child: FilledButton(
                                                                onPressed: () async {
                                                                  try {
                                                                    final waSent = await widget.api.settleTableUpi(
                                                                      qrData['session_id'].toString(),
                                                                      amtPaise,
                                                                      refCtrl.text,
                                                                      whatsappPhone: phoneCtrl.text,
                                                                    );
                                                                    if (!mounted) return;
                                                                    Navigator.pop(qCtx);
                                                                    await _refresh();
                                                                    if (!mounted) return;
                                                                    showDialog(
                                                                      context: context,
                                                                      builder: (pCtx) => Dialog(
                                                                        backgroundColor: Colors.white,
                                                                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
                                                                        child: Padding(
                                                                          padding: const EdgeInsets.all(24),
                                                                          child: Column(
                                                                            mainAxisSize: MainAxisSize.min,
                                                                            children: [
                                                                              const Icon(Icons.check_circle_rounded, color: AppColors.success, size: 58),
                                                                              const SizedBox(height: 12),
                                                                              const Text(
                                                                                'Payment Completed',
                                                                                style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: AppColors.primaryNavy),
                                                                              ),
                                                                              const SizedBox(height: 6),
                                                                              Text(
                                                                                '₹${(amtPaise / 100).toStringAsFixed(2)} received via UPI\n${qrData['label'] ?? t['label']} is now free${waSent ? '\nWhatsApp bill sent!' : ''}',
                                                                                textAlign: TextAlign.center,
                                                                                style: const TextStyle(color: AppColors.secondaryText, fontSize: 13),
                                                                              ),
                                                                              const SizedBox(height: 18),
                                                                              SizedBox(
                                                                                width: double.infinity,
                                                                                height: 46,
                                                                                child: FilledButton(
                                                                                  onPressed: () => Navigator.pop(pCtx),
                                                                                  style: FilledButton.styleFrom(backgroundColor: AppColors.brandOrange),
                                                                                  child: const Text(
                                                                                    'Done',
                                                                                    style: TextStyle(color: AppColors.primaryNavy, fontWeight: FontWeight.w800),
                                                                                  ),
                                                                                ),
                                                                              ),
                                                                            ],
                                                                          ),
                                                                        ),
                                                                      ),
                                                                    );
                                                                  } catch (e) {
                                                                    if (!mounted) return;
                                                                    ScaffoldMessenger.of(context).showSnackBar(
                                                                      SnackBar(content: Text(e.toString()), backgroundColor: AppColors.error),
                                                                    );
                                                                  }
                                                                },
                                                                style: FilledButton.styleFrom(
                                                                  backgroundColor: AppColors.success,
                                                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                                                                ),
                                                                child: const Text('Confirm Paid', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                                                              ),
                                                            ),
                                                            TextButton(
                                                              onPressed: () => Navigator.pop(qCtx),
                                                              child: const Text('Close'),
                                                            ),
                                                          ],
                                                        ),
                                                      ),
                                                    ],
                                                  ),
                                                ),
                                              );
                                            },
                                            icon: const Icon(Icons.qr_code_2_rounded),
                                            label: const Text('Show UPI QR'),
                                          ),
                                        ),
                                      ],
                                    ],
                                  ),
                                ),
                              ),
                            );
                          },
                        );
                      },
                    ),
            ),
          ],
        );
      }

      if (_subPage == 'unpaid') {
        final unpaidOrders = _orders.where((o) {
          final om = o as Map<String, dynamic>;
          final st = (om['status'] ?? '').toString().toUpperCase();
          final pay = (om['payment_status'] ?? '').toString().toUpperCase();
          if (st == 'BILLED' || st == 'CANCELLED' || pay == 'PAID') return false;
          final isQr = _isOrderFromQr(om);
          if (_unpaidFilter == 'QR') return isQr;
          if (_unpaidFilter == 'WAITER') return !isQr;
          return true;
        }).toList();

        return Column(
          children: [
            WaiterPageHeader(
              title: 'Pending Payments (${unpaidOrders.length})',
              onBack: () => setState(() => _subPage = 'dashboard'),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              child: Row(
                children: ['ALL', 'QR', 'WAITER'].map((f) {
                  final selected = _unpaidFilter == f;
                  final label = f == 'ALL' ? 'All' : (f == 'QR' ? 'QR Orders' : 'Waiter Orders');
                  return Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text(label),
                      selected: selected,
                      selectedColor: AppColors.brandOrange,
                      onSelected: (_) => setState(() => _unpaidFilter = f),
                    ),
                  );
                }).toList(),
              ),
            ),
            Expanded(
              child: unpaidOrders.isEmpty
                  ? const EmptyStateWidget(
                      icon: Icons.check_circle_outline_rounded,
                      title: 'No pending payments',
                      subtitle: 'All QR and Waiter orders are paid.',
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: unpaidOrders.length,
                      itemBuilder: (_, i) {
                        final o = unpaidOrders[i] as Map<String, dynamic>;
                        final isQr = _isOrderFromQr(o);
                        final totalPaise = (o['total_paise'] as int?) ?? 0;
                        final tableLabel = (o['table_label'] ?? 'Token #${o['token_number'] ?? '--'}').toString();
                        final tableId = _resolveTableIdForOrder(o);
                        return Card(
                          margin: const EdgeInsets.only(bottom: 10),
                          clipBehavior: Clip.antiAlias,
                          child: InkWell(
                            onTap: () => _openUnpaidOrderOptions(o),
                            child: Padding(
                              padding: const EdgeInsets.all(14),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(tableLabel, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                                      StatusBadge(
                                        label: isQr ? 'QR Order' : 'Waiter Order',
                                        color: isQr ? AppColors.reservedPurple : AppColors.brandOrange,
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    '${o['order_number'] ?? '#'} • ₹${(totalPaise / 100).toStringAsFixed(2)} • Unpaid',
                                    style: const TextStyle(color: AppColors.secondaryText, fontSize: 13, fontWeight: FontWeight.w600),
                                  ),
                                  if (tableId != null && tableId.isNotEmpty) ...[
                                    const SizedBox(height: 10),
                                    Row(
                                      children: [
                                        Expanded(
                                          child: SizedBox(
                                            height: 42,
                                            child: OutlinedButton.icon(
                                              onPressed: () => _openBillSheetForTable(tableId, tableLabel, order: o),
                                              icon: const Icon(Icons.receipt_long_rounded, size: 17),
                                              label: const Text('Bill', style: TextStyle(fontSize: 13)),
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: SizedBox(
                                            height: 42,
                                            child: FilledButton.icon(
                                              onPressed: () => _openUpiQrForTable(tableId, tableLabel),
                                              style: FilledButton.styleFrom(backgroundColor: AppColors.brandOrange),
                                              icon: const Icon(Icons.qr_code_2_rounded, size: 17, color: AppColors.primaryNavy),
                                              label: const Text('Show UPI QR', style: TextStyle(fontSize: 13, color: AppColors.primaryNavy, fontWeight: FontWeight.w700)),
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ] else ...[
                                    const SizedBox(height: 10),
                                    Row(
                                      children: [
                                        Expanded(
                                          child: SizedBox(
                                            height: 42,
                                            child: OutlinedButton.icon(
                                              onPressed: () => _confirmCashForOrder(o),
                                              icon: const Icon(Icons.payments_rounded, size: 17),
                                              label: const Text('Cash Paid', style: TextStyle(fontSize: 13)),
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: SizedBox(
                                            height: 42,
                                            child: FilledButton.icon(
                                              onPressed: () => _openUpiQrForOrder(o),
                                              style: FilledButton.styleFrom(backgroundColor: AppColors.brandOrange),
                                              icon: const Icon(Icons.qr_code_2_rounded, size: 17, color: AppColors.primaryNavy),
                                              label: const Text('Show UPI QR', style: TextStyle(fontSize: 13, color: AppColors.primaryNavy, fontWeight: FontWeight.w700)),
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ),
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
                        final wf = (o['order_workflow'] ?? '').toString();
                        final sourceTag = wf == 'COUNTER_TOKEN' ? 'Counter' : (_isOrderFromQr(o) ? 'QR' : 'Waiter');
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: LiveOrderCard(
                            orderNumber: '${o['order_number'] ?? '#'} • $sourceTag',
                            tableLabel: (o['table_label'] ?? 'Token #${o['token_number'] ?? '--'}').toString(),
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

      if (_subPage == 'new_order' || _subPage == 'menu') {
        final isOrderMode = _subPage == 'new_order';
        final filteredMenu = _menuItems.where((m) {
          final name = (m['name'] ?? '').toString().toLowerCase();
          return _menuSearch.isEmpty || name.contains(_menuSearch.toLowerCase());
        }).toList();
        final totalItems = _cart.values.fold<int>(0, (s, q) => s + q);

        return Column(
          children: [
            WaiterPageHeader(
              title: isOrderMode ? 'New Order' : 'Menu',
              onBack: () => setState(() => _subPage = 'dashboard'),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              child: TextField(
                onChanged: (v) => setState(() => _menuSearch = v),
                decoration: const InputDecoration(
                  hintText: 'Search menu items...',
                  prefixIcon: Icon(Icons.search),
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
              ),
            ),
            Expanded(
              child: filteredMenu.isEmpty
                  ? const EmptyStateWidget(
                      icon: Icons.restaurant_menu_rounded,
                      title: 'No menu items',
                      subtitle: 'Menu items for this branch will appear here.',
                    )
                  : ListView.builder(
                      padding: const EdgeInsets.all(16),
                      itemCount: filteredMenu.length,
                      itemBuilder: (_, i) {
                        final item = filteredMenu[i] as Map<String, dynamic>;
                        final id = item['id'].toString();
                        final qty = _cart[id] ?? 0;
                        final pricePaise = (item['base_price_paise'] as int?) ?? 0;
                        final rawImg = (item['image_thumb'] ??
                                item['image_card'] ??
                                item['image_original'] ??
                                item['image_url'] ??
                                '')
                            .toString();
                        final imgUrl = rawImg.startsWith('http')
                            ? rawImg
                            : (rawImg.isNotEmpty ? 'https://servemyfood.fusionengine.in$rawImg' : '');
                        return Card(
                          margin: const EdgeInsets.only(bottom: 8),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                            child: Row(
                              children: [
                                ClipRRect(
                                  borderRadius: BorderRadius.circular(10),
                                  child: imgUrl.isNotEmpty
                                      ? Image.network(
                                          imgUrl,
                                          width: 52,
                                          height: 52,
                                          fit: BoxFit.cover,
                                          errorBuilder: (_, __, ___) => Container(
                                            width: 52,
                                            height: 52,
                                            color: AppColors.background,
                                            child: const Icon(Icons.fastfood_rounded, color: AppColors.brandOrange),
                                          ),
                                        )
                                      : Container(
                                          width: 52,
                                          height: 52,
                                          color: AppColors.background,
                                          child: const Icon(Icons.fastfood_rounded, color: AppColors.brandOrange),
                                        ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Text(
                                        (item['name'] ?? 'Dish').toString(),
                                        maxLines: 2,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        '₹${(pricePaise / 100).toStringAsFixed(0)}',
                                        style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.brandOrange),
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 6),
                                if (!isOrderMode)
                                  FilledButton(
                                    onPressed: () => setState(() {
                                      _cart[id] = qty + 1;
                                      _subPage = 'new_order';
                                    }),
                                    style: FilledButton.styleFrom(
                                      backgroundColor: AppColors.brandOrange,
                                      padding: const EdgeInsets.symmetric(horizontal: 14),
                                      minimumSize: const Size(0, 38),
                                    ),
                                    child: const Text('Add', style: TextStyle(color: AppColors.primaryNavy, fontWeight: FontWeight.w700)),
                                  )
                                else if (qty == 0)
                                  OutlinedButton(
                                    onPressed: () => setState(() => _cart[id] = 1),
                                    style: OutlinedButton.styleFrom(
                                      padding: const EdgeInsets.symmetric(horizontal: 14),
                                      minimumSize: const Size(0, 38),
                                    ),
                                    child: const Text('+ Add'),
                                  )
                                else
                                  Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      IconButton(
                                        visualDensity: VisualDensity.compact,
                                        icon: const Icon(Icons.remove_circle_outline),
                                        onPressed: () => setState(() {
                                          if (qty <= 1) {
                                            _cart.remove(id);
                                            _cartNotes.remove(id);
                                          } else {
                                            _cart[id] = qty - 1;
                                          }
                                        }),
                                      ),
                                      Text('$qty', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                                      IconButton(
                                        visualDensity: VisualDensity.compact,
                                        icon: const Icon(Icons.add_circle, color: AppColors.brandOrange),
                                        onPressed: () => setState(() => _cart[id] = qty + 1),
                                      ),
                                    ],
                                  ),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
            ),
            if (isOrderMode && totalItems > 0)
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: Theme.of(context).cardColor,
                  border: const Border(top: BorderSide(color: AppColors.border)),
                ),
                child: SizedBox(
                  width: double.infinity,
                  height: 50,
                  child: FilledButton(
                    onPressed: _submittingOrder
                        ? null
                        : () {
                            showModalBottomSheet(
                              context: context,
                              isScrollControlled: true,
                              builder: (sheetCtx) => StatefulBuilder(
                                builder: (sheetCtx, setSheetState) {
                                  final selectedEntries = _cart.entries.toList();
                                  return DraggableScrollableSheet(
                                    expand: false,
                                    initialChildSize: 0.72,
                                    maxChildSize: 0.92,
                                    builder: (_, scrollCtrl) => Padding(
                                      padding: EdgeInsets.only(
                                        left: 16,
                                        right: 16,
                                        top: 16,
                                        bottom: MediaQuery.of(sheetCtx).viewInsets.bottom + 16,
                                      ),
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            'Selected Items (${selectedEntries.fold<int>(0, (s, e) => s + e.value)})',
                                            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                                          ),
                                          const SizedBox(height: 12),
                                          Expanded(
                                            child: ListView.builder(
                                              controller: scrollCtrl,
                                              itemCount: selectedEntries.length,
                                              itemBuilder: (_, idx) {
                                                final entry = selectedEntries[idx];
                                                final dish = _menuItems.cast<Map<String, dynamic>>().firstWhere(
                                                      (m) => m['id'].toString() == entry.key,
                                                      orElse: () => {'name': 'Item', 'base_price_paise': 0},
                                                    );
                                                final note = _cartNotes[entry.key] ?? '';
                                                return Card(
                                                  margin: const EdgeInsets.only(bottom: 10),
                                                  child: Padding(
                                                    padding: const EdgeInsets.all(12),
                                                    child: Column(
                                                      crossAxisAlignment: CrossAxisAlignment.start,
                                                      children: [
                                                        Row(
                                                          children: [
                                                            Expanded(
                                                              child: Text(
                                                                '${entry.value}x ${dish['name']}',
                                                                style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
                                                              ),
                                                            ),
                                                            IconButton(
                                                              icon: const Icon(Icons.delete_outline, color: AppColors.error),
                                                              onPressed: () {
                                                                setState(() {
                                                                  _cart.remove(entry.key);
                                                                  _cartNotes.remove(entry.key);
                                                                });
                                                                setSheetState(() {});
                                                                if (_cart.isEmpty) Navigator.pop(sheetCtx);
                                                              },
                                                            ),
                                                          ],
                                                        ),
                                                        Wrap(
                                                          spacing: 8,
                                                          children: ['Mild', 'Medium', 'Spicy'].map((spice) {
                                                            final active = note.contains(spice);
                                                            return ChoiceChip(
                                                              label: Text(spice),
                                                              selected: active,
                                                              onSelected: (_) {
                                                                setState(() => _cartNotes[entry.key] = spice);
                                                                setSheetState(() {});
                                                              },
                                                            );
                                                          }).toList(),
                                                        ),
                                                        const SizedBox(height: 8),
                                                        TextFormField(
                                                          initialValue: note,
                                                          decoration: const InputDecoration(
                                                            hintText: 'Custom note (e.g. No onion, extra spicy)',
                                                            border: OutlineInputBorder(),
                                                            isDense: true,
                                                          ),
                                                          onChanged: (v) => _cartNotes[entry.key] = v.trim(),
                                                        ),
                                                      ],
                                                    ),
                                                  ),
                                                );
                                              },
                                            ),
                                          ),
                                          const SizedBox(height: 10),
                                          SizedBox(
                                            width: double.infinity,
                                            height: 50,
                                            child: FilledButton(
                                              onPressed: _submittingOrder
                                                  ? null
                                                  : () async {
                                                      Navigator.pop(sheetCtx);
                                                      setState(() => _submittingOrder = true);
                                                      try {
                                                        final firstItem = _menuItems.isNotEmpty ? _menuItems.first as Map<String, dynamic> : null;
                                                        final res = await widget.api.createOrder(
                                                          tableId: _selectedTableId,
                                                          fallbackBranchId: firstItem?['branch_id']?.toString(),
                                                          items: _cart.entries
                                                              .map((e) => {
                                                                    'menu_item_id': e.key,
                                                                    'quantity': e.value,
                                                                    'course': 'MAIN',
                                                                    'is_fired': true,
                                                                    if ((_cartNotes[e.key] ?? '').isNotEmpty) 'notes': _cartNotes[e.key],
                                                                  })
                                                              .toList(),
                                                        );
                                                        if (!mounted) return;
                                                        final queued = res['queued'] == true;
                                                        ScaffoldMessenger.of(context).showSnackBar(
                                                          SnackBar(
                                                            content: Text(queued ? 'Saved offline — will auto-sync when online' : 'Order sent to kitchen!'),
                                                          ),
                                                        );
                                                        setState(() {
                                                          _cart.clear();
                                                          _cartNotes.clear();
                                                          _subPage = 'live';
                                                        });
                                                        await _refresh();
                                                      } catch (e) {
                                                        if (!mounted) return;
                                                        ScaffoldMessenger.of(context).showSnackBar(
                                                          SnackBar(content: Text(e.toString()), backgroundColor: AppColors.error),
                                                        );
                                                      } finally {
                                                        if (mounted) setState(() => _submittingOrder = false);
                                                      }
                                                    },
                                              style: FilledButton.styleFrom(backgroundColor: AppColors.brandOrange),
                                              child: Text(
                                                _submittingOrder ? 'Submitting...' : 'Confirm & Submit to Kitchen',
                                                style: const TextStyle(color: AppColors.primaryNavy, fontWeight: FontWeight.w800),
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  );
                                },
                              ),
                            );
                          },
                    style: FilledButton.styleFrom(backgroundColor: AppColors.brandOrange),
                    child: Text(
                      'Review & Customize ($totalItems Items)',
                      style: const TextStyle(color: AppColors.primaryNavy, fontWeight: FontWeight.w800),
                    ),
                  ),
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
                    _isOnline
                        ? (_offlineQueueCount > 0 ? 'Synced • $_offlineQueueCount pending' : 'Synced • Live updates active')
                        : (_offlineQueueCount > 0 ? 'Offline • $_offlineQueueCount queued' : 'Offline • Retrying sync'),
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
                onTap: () => setState(() => _subPage = 'new_order'),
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
                onTap: () => setState(() => _subPage = 'menu'),
              ),
              QuickActionCard(
                label: 'Unpaid Bills',
                icon: Icons.payments_outlined,
                onTap: () => setState(() => _subPage = 'unpaid'),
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
                      try {
                        await widget.api.acknowledgeRequest(r['id'].toString());
                        if (!mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('Request acknowledged')),
                        );
                        await _refresh();
                      } catch (e) {
                        if (!mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(content: Text(e.toString()), backgroundColor: AppColors.error),
                        );
                      }
                    },
                    onComplete: () async {
                      try {
                        await widget.api.completeRequest(r['id'].toString());
                        if (!mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('Request marked done!')),
                        );
                        await _refresh();
                      } catch (e) {
                        if (!mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(content: Text(e.toString()), backgroundColor: AppColors.error),
                        );
                      }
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
              ListTile(
                leading: const Icon(Icons.record_voice_over_rounded, color: AppColors.brandOrange),
                title: const Text('Test Sound & Voice'),
                trailing: const Icon(Icons.play_arrow_rounded),
                onTap: () {
                  final msg = _tamil ? 'மேசை 1 ஆர்டர் தயாராக உள்ளது' : 'Order ready for Table 1';
                  NotificationService.showAlert(
                    id: 999,
                    title: 'Test Voice Alert',
                    body: msg,
                    tamil: _tamil,
                  );
                },
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Column(
            children: [
              ListTile(
                leading: const Icon(Icons.table_restaurant_rounded, color: AppColors.brandOrange),
                title: const Text('Tables & Sections'),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: () => setState(() {
                  _tabIndex = 0;
                  _subPage = 'tables';
                }),
              ),
              ListTile(
                leading: const Icon(Icons.add_circle_outline_rounded, color: AppColors.brandOrange),
                title: const Text('New Order'),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: () => setState(() {
                  _tabIndex = 0;
                  _subPage = 'new_order';
                }),
              ),
              ListTile(
                leading: const Icon(Icons.receipt_long_rounded, color: AppColors.brandOrange),
                title: const Text('Live Orders'),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: () => setState(() {
                  _tabIndex = 0;
                  _subPage = 'live';
                }),
              ),
              ListTile(
                leading: const Icon(Icons.restaurant_menu_rounded, color: AppColors.brandOrange),
                title: const Text('Menu'),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: () => setState(() {
                  _tabIndex = 0;
                  _subPage = 'menu';
                }),
              ),
              ListTile(
                leading: const Icon(Icons.lock_reset_rounded, color: AppColors.brandOrange),
                title: const Text('Change Password'),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => ChangePasswordScreen(
                      api: widget.api,
                      forced: false,
                      onDone: () => Navigator.of(context).pop(),
                    ),
                  ),
                ),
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

class ChangePasswordScreen extends StatefulWidget {
  final ApiService api;
  final bool forced;
  final VoidCallback onDone;

  const ChangePasswordScreen({
    super.key,
    required this.api,
    required this.forced,
    required this.onDone,
  });

  @override
  State<ChangePasswordScreen> createState() => _ChangePasswordScreenState();
}

class _ChangePasswordScreenState extends State<ChangePasswordScreen> {
  final _currentCtrl = TextEditingController();
  final _newCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();
  bool _saving = false;
  String? _error;

  Future<void> _submit() async {
    if (_newCtrl.text != _confirmCtrl.text) {
      setState(() => _error = 'New passwords do not match');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.api.changePassword(_currentCtrl.text, _newCtrl.text);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Password updated!')),
      );
      widget.onDone();
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        backgroundColor: AppColors.primaryNavy,
        foregroundColor: Colors.white,
        automaticallyImplyLeading: !widget.forced,
        title: Text(widget.forced ? 'Set New Password' : 'Change Password'),
      ),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          if (widget.forced)
            const Padding(
              padding: EdgeInsets.only(bottom: 14),
              child: Text(
                'Please replace your temporary default password before continuing.',
                style: TextStyle(color: AppColors.secondaryText),
              ),
            ),
          TextField(
            controller: _currentCtrl,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'Current Password', border: OutlineInputBorder()),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _newCtrl,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'New Password', border: OutlineInputBorder()),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _confirmCtrl,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'Confirm New Password', border: OutlineInputBorder()),
          ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Text(_error!, style: const TextStyle(color: AppColors.error)),
          ],
          const SizedBox(height: 18),
          SizedBox(
            height: 50,
            child: FilledButton(
              onPressed: _saving ? null : _submit,
              style: FilledButton.styleFrom(backgroundColor: AppColors.brandOrange),
              child: _saving
                  ? const CircularProgressIndicator(color: AppColors.primaryNavy)
                  : const Text('Update Password', style: TextStyle(color: AppColors.primaryNavy, fontWeight: FontWeight.w800)),
            ),
          ),
        ],
      ),
    );
  }
}
