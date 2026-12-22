import React, { useState, useEffect, useRef, useCallback } from 'react';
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
import { useColors } from '../../hooks/useColors';
import { posthog } from '../../config/posthog';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { useThemeStore } from '../../store/themeStore';
import { useAppStore } from '../../store/appStore';

const COUNTRY_CODE = '+91';
const RESEND_COOLDOWN_SECONDS = 30;

type RootStackParamList = {
  Login: undefined;
  OTPVerification: {
    mode?: 'phone' | 'email';
    phoneNumber?: string;
    email?: string;
  };
};

export default function OTPVerificationScreen() {
  const c = useColors();
  const resolved = useThemeStore((s) => s.resolved);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'OTPVerification'>>();
  const insets = useSafeAreaInsets();

  const { mode: rawMode, phoneNumber = '', email = '' } = route.params || {};
  const mode: 'phone' | 'email' = rawMode || (email ? 'email' : 'phone');

  const [otp, setOtp] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [resendCooldown, setResendCooldown] = useState(RESEND_COOLDOWN_SECONDS);
  const otpInputRef = useRef<TextInput>(null);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const handleVerifyOtp = useCallback(
    async (code: string) => {
      if (isSubmittingRef.current) return;
      if (code.length !== 6) {
        setError('Please enter the 6-digit verification code.');
        return;
      }

      isSubmittingRef.current = true;
      setError('');
      setInfoMessage('');
      setIsLoading(true);

      try {
        const verifyResult =
          mode === 'email'
            ? await supabase.auth.verifyOtp({
                email,
                token: code,
                type: 'email',
              })
            : await supabase.auth.verifyOtp({
                phone: `${COUNTRY_CODE}${phoneNumber}`,
                token: code,
                type: 'sms',
              });

        const { data, error: verifyError } = verifyResult;

        if (verifyError) throw verifyError;
        if (!data.session || !data.user) throw new Error('Failed to create session.');

        posthog.identify(data.user.id, {
          $set: {
            phone: data.user.phone || null,
            email: data.user.email || null,
            auth_provider: mode,
          },
          $set_once: { first_login_date: new Date().toISOString() },
        });
        posthog.capture('otp_verified', { user_id: data.user.id, method: mode });

        useAppStore.getState().setHasCompletedOnboarding(true);
      } catch (err: any) {
        console.error('OTP verification failed', err, { source: 'OTPVerificationScreen' });
        setError(err.message || 'Invalid OTP. Please try again.');
      } finally {
        isSubmittingRef.current = false;
        setIsLoading(false);
      }
    },
    [mode, email, phoneNumber]
  );

  useEffect(() => {
    if (otp.length === 6) {
      handleVerifyOtp(otp);
    }
  }, [otp, handleVerifyOtp]);

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isLoading) return;
    setError('');
    setInfoMessage('');
    setIsLoading(true);
    try {
      const resendResult =
        mode === 'email'
          ? await supabase.auth.signInWithOtp({
              email,
              options: { shouldCreateUser: true },
            })
          : await supabase.auth.signInWithOtp({
              phone: `${COUNTRY_CODE}${phoneNumber}`,
            });

      if (resendResult.error) throw resendResult.error;
      setOtp('');
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setInfoMessage(
        mode === 'email'
          ? 'A new 6-digit code has been sent to your email.'
          : 'A new 6-digit OTP has been sent to your mobile number.'
      );
    } catch (err: any) {
      console.error('OTP resend failed', err, { source: 'OTPVerificationScreen' });
      setError(err.message || 'Failed to resend OTP. Please try again later.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleBoxPress = () => {
    otpInputRef.current?.focus();
  };

  const destinationLabel =
    mode === 'email' ? email : `${COUNTRY_CODE} ${phoneNumber}`;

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
            {/* Back Button */}
            <TouchableOpacity
              style={styles.backButton}
              onPress={() => navigation.goBack()}
            >
              <Ionicons name="arrow-back" size={24} color={c.text} />
            </TouchableOpacity>

            <View style={[styles.iconCircle, { backgroundColor: c.brand }]}>
              <Ionicons
                name={mode === 'email' ? 'mail-open' : 'lock-closed'}
                size={28}
                color="#ffffff"
              />
            </View>

            <Text style={[styles.title, { color: c.text }]}>
              {mode === 'email' ? 'Verify Email Code' : 'Verify OTP'}
            </Text>
            <Text style={[styles.subtitle, { color: c.textSecondary }]}>
              Enter the 6-digit code sent to{'\n'}
              <Text style={{ fontWeight: '700', color: c.text }}>{destinationLabel}</Text>
            </Text>

            {error !== '' && (
              <View style={[styles.errorBanner, { backgroundColor: c.errorBg }]}>
                <Ionicons name="alert-circle" size={18} color={c.error} />
                <Text style={[styles.errorText, { color: c.error }]}>{error}</Text>
              </View>
            )}

            {infoMessage !== '' && (
              <View style={[styles.infoBanner, { backgroundColor: c.successBg }]}>
                <Ionicons name="checkmark-circle" size={18} color={c.success} />
                <Text style={[styles.infoText, { color: c.success }]}>{infoMessage}</Text>
              </View>
            )}

            <View style={styles.formSection}>
              {/* Hidden TextInput that captures keyboard input */}
              <TextInput
                ref={otpInputRef}
                style={styles.hiddenInput}
                keyboardType="number-pad"
                maxLength={6}
                value={otp}
                onChangeText={(val) => setOtp(val.replace(/\D/g, ''))}
                autoFocus
                caretHidden={true}
                textContentType="oneTimeCode"
                autoComplete={mode === 'phone' ? 'sms-otp' : 'one-time-code'}
              />

              {/* Visual OTP digit boxes */}
              <TouchableOpacity
                style={styles.otpBoxRow}
                onPress={handleBoxPress}
                activeOpacity={0.8}
              >
                {Array.from({ length: 6 }).map((_, i) => (
                  <View
                    key={i}
                    style={[
                      styles.otpBox,
                      {
                        borderColor:
                          i === otp.length ? c.brand : otp[i] ? c.borderDark : c.borderMedium,
                        backgroundColor: c.input,
                        borderWidth: i === otp.length ? 2 : 1.5,
                      },
                    ]}
                  >
                    <Text style={[styles.otpDigit, { color: c.text }]}>
                      {otp[i] || ''}
                    </Text>
                  </View>
                ))}
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.primaryButton,
                  { backgroundColor: c.brand },
                  (isLoading || otp.length < 6) && styles.primaryButtonDisabled,
                ]}
                onPress={() => handleVerifyOtp(otp)}
                disabled={isLoading || otp.length < 6}
                activeOpacity={0.8}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.primaryButtonText}>Verify & Login</Text>
                )}
              </TouchableOpacity>

              <View style={styles.footerRow}>
                <Text style={[styles.footerText, { color: c.textSecondary }]}>
                  Didn't receive code?
                </Text>
                <TouchableOpacity
                  onPress={handleResendOtp}
                  disabled={isLoading || resendCooldown > 0}
                >
                  <Text
                    style={[
                      styles.resendText,
                      { color: resendCooldown > 0 ? c.textTertiary : c.brand },
                    ]}
                  >
                    {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}
                  </Text>
                </TouchableOpacity>
              </View>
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
    paddingVertical: 40,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 24,
    paddingHorizontal: 28,
    paddingVertical: 36,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 24,
    elevation: 8,
    position: 'relative',
  },
  backButton: {
    position: 'absolute',
    top: 20,
    left: 20,
    padding: 8,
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
    marginTop: 12,
    width: '100%',
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 12,
    width: '100%',
    gap: 8,
  },
  infoText: {
    flex: 1,
    fontSize: 13,
  },
  formSection: {
    width: '100%',
    marginTop: 24,
  },
  hiddenInput: {
    position: 'absolute',
    opacity: 0,
    height: 0,
    width: 0,
  },
  otpBoxRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 24,
    gap: 8,
  },
  otpBox: {
    flex: 1,
    aspectRatio: 1,
    maxWidth: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  otpDigit: {
    fontSize: 24,
    fontWeight: '700',
  },
  primaryButton: {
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
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 24,
    gap: 8,
  },
  footerText: {
    fontSize: 14,
  },
  resendText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
