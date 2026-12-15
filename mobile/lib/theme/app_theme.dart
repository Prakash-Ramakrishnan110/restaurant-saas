import 'package:flutter/material.dart';

class AppColors {
  static const Color primaryNavy = Color(0xFF0B1F3A);
  static const Color deepNavy = Color(0xFF071A2E);
  static const Color brandOrange = Color(0xFFF47700);
  static const Color background = Color(0xFFF5F7FA);
  static const Color cardBackground = Color(0xFFFFFFFF);
  static const Color primaryText = Color(0xFF142033);
  static const Color secondaryText = Color(0xFF748094);
  static const Color success = Color(0xFF10A779);
  static const Color warning = Color(0xFFF59E0B);
  static const Color error = Color(0xFFE5484D);
  static const Color border = Color(0xFFE5EAF0);
  static const Color reservedPurple = Color(0xFF7C3AED);
  static const Color newBlue = Color(0xFF2563EB);
}

class AppTheme {
  static ThemeData light() {
    return ThemeData(
      useMaterial3: true,
      scaffoldBackgroundColor: AppColors.background,
      colorScheme: ColorScheme.fromSeed(
        seedColor: AppColors.brandOrange,
        primary: AppColors.primaryNavy,
        secondary: AppColors.brandOrange,
        surface: AppColors.cardBackground,
      ),
      cardTheme: CardThemeData(
        color: AppColors.cardBackground,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: const BorderSide(color: AppColors.border),
        ),
      ),
    );
  }

  static ThemeData dark() {
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      scaffoldBackgroundColor: AppColors.deepNavy,
      colorScheme: ColorScheme.fromSeed(
        seedColor: AppColors.brandOrange,
        brightness: Brightness.dark,
        primary: AppColors.brandOrange,
        surface: AppColors.primaryNavy,
      ),
      cardTheme: CardThemeData(
        color: AppColors.primaryNavy,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: const BorderSide(color: Color(0xFF1E3A5F)),
        ),
      ),
    );
  }
}
