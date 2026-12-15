import 'package:flutter_test/flutter_test.dart';
import 'package:servemyfood_waiter/main.dart';

void main() {
  testWidgets('App smoke test', (WidgetTester tester) async {
    await tester.pumpWidget(const ServeMyFoodWaiterApp());
    expect(find.byType(ServeMyFoodWaiterApp), findsOneWidget);
  });
}
