import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../lib/supabase';
import { signInWithGoogle } from '../../lib/oauth';
import { useColors } from '../../hooks/useColors';
import { posthog } from '../../config/posthog';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useThemeStore } from '../../store/themeStore';
import { useAppStore } from '../../store/appStore';

const COUNTRY_CODE = '+91';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type AuthMethod = 'phone' | 'email';

export default function LoginScreen() {
  const c = useColors();
  const resolved = useThemeStore((s) => s.resolved);
  const navigation = useNavigation<NativeStackNavigationProp<any>>();
  const insets = useSafeAreaInsets();

  const [authMethod, setAuthMethod] = useState<AuthMethod>('phone');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [error, setError] = useState('');

  const switchMethod = (method: AuthMethod) => {
    if (method === authMethod) return;
    setAuthMethod(method);
    setError('');
  };

  const handlePhoneSubmit = async () => {
    setError('');

    if (!/^\d{10}$/.test(phoneNumber)) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }

    setIsLoading(true);
    try {
      const fullPhoneNumber = `${COUNTRY_CODE}${phoneNumber.trim()}`;

      const { error: otpError } = await supabase.auth.signInWithOtp({
        phone: fullPhoneNumber,
      });

      if (otpError) throw otpError;

      posthog.capture('otp_requested', {
        method: 'phone',
        country_code: COUNTRY_CODE,
      });

      navigation.navigate('OTPVerification', {
        mode: 'phone',
        phoneNumber: phoneNumber.trim(),
      });
    } catch (err: any) {
      console.error('OTP send failed', err, { source: 'LoginScreen' });
      setError(err.message || 'Failed to send OTP. Please check the number.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleEmailSubmit = async () => {
    setError('');

    const normalizedEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    setIsLoading(true);
    try {
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: normalizedEmail,
        options: {
          shouldCreateUser: true,
        },
      });

      if (otpError) throw otpError;

      posthog.capture('otp_requested', { method: 'email' });

      navigation.navigate('OTPVerification', {
        mode: 'email',
        email: normalizedEmail,
      });
    } catch (err: any) {
      console.error('Email OTP send failed', err, { source: 'LoginScreen' });
      setError(err.message || 'Failed to send verification code. Please check your email.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setIsGoogleLoading(true);
    try {
      const result = await signInWithGoogle();
      if (result.status === 'success') {
        posthog.identify(result.user.id, {
          $set: {
            email: result.user.email || null,
            phone: result.user.phone || null,
            auth_provider: 'google',
          },
          $set_once: { first_login_date: new Date().toISOString() },
        });
        posthog.capture('google_login_completed', { user_id: result.user.id });
        useAppStore.getState().setHasCompletedOnboarding(true);
      }
    } catch (err: any) {
      console.error('Google sign-in failed', err, { source: 'LoginScreen' });
      setError(err.message || 'Google sign-in failed. Please try again.');
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const isSubmitDisabled =
    isLoading ||
    isGoogleLoading ||
    (authMethod === 'phone'
      ? phoneNumber.length < 10
      : !EMAIL_REGEX.test(email.trim().toLowerCase()));

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      <StatusBar
        barStyle={resolved === 'dark' ? 'light-content' : 'dark-content'}
        backgroundColor={c.bg}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[styles.card, { backgroundColor: c.card }]}>
            {/* Header Icon */}
            <View style={[styles.iconCircle, { backgroundColor: c.brand }]}>
              <Ionicons name="person" size={28} color="#ffffff" />
            </View>

            <Text style={[styles.title, { color: c.text }]}>Patient Login</Text>
            <Text style={[styles.subtitle, { color: c.textSecondary }]}>
              Manage your health and book{'\n'}appointments with ease.
            </Text>

            {/* Error Banner */}
            {error !== '' && (
              <View style={[styles.errorBanner, { backgroundColor: c.errorBg }]}>
                <Ionicons name="alert-circle" size={18} color={c.error} />
                <Text style={[styles.errorText, { color: c.error }]}>{error}</Text>
              </View>
            )}

            {/* Google Sign-In */}
            <TouchableOpacity
              style={[
                styles.googleButton,
                {
                  backgroundColor: c.input,
                  borderColor: c.borderMedium,
                },
                (isGoogleLoading || isLoading) && styles.primaryButtonDisabled,
              ]}
              onPress={handleGoogleSignIn}
              disabled={isGoogleLoading || isLoading}
              activeOpacity={0.8}
              testID="google-signin-button"
            >
              {isGoogleLoading ? (
                <ActivityIndicator size="small" color={c.brand} />
              ) : (
                <>
                  <Ionicons name="logo-google" size={20} color="#EA4335" />
                  <Text style={[styles.googleButtonText, { color: c.text }]}>
                    Continue with Google
                  </Text>
                </>
              )}
            </TouchableOpacity>

            {/* Divider */}
            <View style={styles.dividerRow}>
              <View style={[styles.dividerLine, { backgroundColor: c.borderMedium }]} />
              <Text style={[styles.dividerText, { color: c.textTertiary }]}>or sign in with OTP</Text>
              <View style={[styles.dividerLine, { backgroundColor: c.borderMedium }]} />
            </View>

            {/* Auth Method Toggle (Phone / Email) */}
            <View style={[styles.segmentedControl, { backgroundColor: c.cardAlt }]}>
              <TouchableOpacity
                style={[
                  styles.segmentButton,
                  authMethod === 'phone' && [
                    styles.segmentButtonActive,
                    { backgroundColor: c.card },
                  ],
                ]}
                onPress={() => switchMethod('phone')}
                disabled={isLoading || isGoogleLoading}
                activeOpacity={0.8}
                testID="auth-tab-phone"
              >
                <Ionicons
                  name="call-outline"
                  size={16}
                  color={authMethod === 'phone' ? c.brand : c.textSecondary}
                />
                <Text
                  style={[
                    styles.segmentText,
                    { color: authMethod === 'phone' ? c.text : c.textSecondary },
                  ]}
                >
                  Phone
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.segmentButton,
                  authMethod === 'email' && [
                    styles.segmentButtonActive,
                    { backgroundColor: c.card },
                  ],
                ]}
                onPress={() => switchMethod('email')}
                disabled={isLoading || isGoogleLoading}
                activeOpacity={0.8}
                testID="auth-tab-email"
              >
                <Ionicons
                  name="mail-outline"
                  size={16}
                  color={authMethod === 'email' ? c.brand : c.textSecondary}
                />
                <Text
                  style={[
                    styles.segmentText,
                    { color: authMethod === 'email' ? c.text : c.textSecondary },
                  ]}
                >
                  Email OTP
                </Text>
              </TouchableOpacity>
            </View>

            {/* Form Section */}
            <View style={styles.formSection}>
              {authMethod === 'phone' ? (
                <>
                  <Text style={[styles.inputLabel, { color: c.textSecondary }]}>
                    Mobile Number
                  </Text>
                  <View
                    style={[
                      styles.phoneInputRow,
                      { borderColor: c.borderMedium, backgroundColor: c.input },
                    ]}
                  >
                    <View
                      style={[
                        styles.countryCodeBox,
                        { backgroundColor: c.cardAlt, borderRightColor: c.borderMedium },
                      ]}
                    >
                      <Text style={[styles.countryCodeText, { color: c.text }]}>
                        {COUNTRY_CODE}
                      </Text>
                    </View>
                    <TextInput
                      style={[styles.phoneInput, { color: c.text }]}
                      placeholder="Enter 10-digit number"
                      placeholderTextColor={c.textTertiary}
                      keyboardType="number-pad"
                      maxLength={10}
                      value={phoneNumber}
                      onChangeText={(val) => setPhoneNumber(val.replace(/\D/g, ''))}
                      returnKeyType="done"
                      onSubmitEditing={handlePhoneSubmit}
                      testID="phone-input"
                    />
                  </View>
                </>
              ) : (
                <>
                  <Text style={[styles.inputLabel, { color: c.textSecondary }]}>
                    Email Address
                  </Text>
                  <View
                    style={[
                      styles.phoneInputRow,
                      { borderColor: c.borderMedium, backgroundColor: c.input },
                    ]}
                  >
                    <View style={styles.emailIconBox}>
                      <Ionicons name="mail-outline" size={18} color={c.textTertiary} />
                    </View>
                    <TextInput
                      style={[styles.phoneInput, { color: c.text }]}
                      placeholder="you@example.com"
                      placeholderTextColor={c.textTertiary}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="email"
                      value={email}
                      onChangeText={setEmail}
                      returnKeyType="done"
                      onSubmitEditing={handleEmailSubmit}
                      testID="email-input"
                    />
                  </View>
                </>
              )}

              <TouchableOpacity
                style={[
                  styles.primaryButton,
                  { backgroundColor: c.brand },
                  isSubmitDisabled && styles.primaryButtonDisabled,
                ]}
                onPress={authMethod === 'phone' ? handlePhoneSubmit : handleEmailSubmit}
                disabled={isSubmitDisabled}
                activeOpacity={0.8}
                testID="send-otp-button"
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.primaryButtonText}>
                    {authMethod === 'phone' ? 'Send OTP' : 'Send Email OTP'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingVertical: 32,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 24,
    elevation: 8,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 16,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 14,
    width: '100%',
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
  },
  googleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    width: '100%',
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  googleButtonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginVertical: 18,
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    fontSize: 12,
    fontWeight: '600',
  },
  segmentedControl: {
    flexDirection: 'row',
    width: '100%',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segmentButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 9,
    gap: 6,
  },
  segmentButtonActive: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '600',
  },
  formSection: {
    width: '100%',
    marginTop: 18,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },
  phoneInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 12,
    overflow: 'hidden',
  },
  countryCodeBox: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRightWidth: 1,
  },
  countryCodeText: {
    fontSize: 16,
    fontWeight: '600',
  },
  emailIconBox: {
    paddingLeft: 14,
  },
  phoneInput: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 16,
  },
  primaryButton: {
    marginTop: 20,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    width: '100%',
  },
  primaryButtonDisabled: {
    opacity: 0.6,
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
});
