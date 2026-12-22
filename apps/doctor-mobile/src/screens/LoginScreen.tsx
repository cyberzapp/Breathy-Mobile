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
  Modal,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabaseClient';
import { signInWithGoogle } from '../lib/oauth';
import { Screen } from '../components/Screen';
import { posthog } from '../config/posthog';
import { Logger } from '../utils/logger';

// ---------------------------------------------------------------------------
// LoginScreen
// ---------------------------------------------------------------------------
// Supports:
//   1. Sign in with Google (Supabase OAuth + PKCE deep link)
//   2. Phone Number + 6-digit SMS OTP (E.164 +91XXXXXXXXXX)
//   3. Email ID + 6-digit Email OTP
// ---------------------------------------------------------------------------

const COUNTRY_CODE = '+91';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_COOLDOWN_SECONDS = 60;

type AuthMethod = 'phone' | 'email';

export default function LoginScreen() {
  // --- State ---
  const [authMethod, setAuthMethod] = useState<AuthMethod>('phone');
  const [step, setStep] = useState<'enter-credentials' | 'enter-otp'>('enter-credentials');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [isTermsModalOpen, setIsTermsModalOpen] = useState(false);

  const otpInputRef = useRef<TextInput>(null);
  const isVerifyingRef = useRef(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const switchMethod = (method: AuthMethod) => {
    if (method === authMethod) return;
    setAuthMethod(method);
    setError('');
    setInfoMessage('');
  };

  // --- Core Logic: Send OTP (Phone or Email) ---
  const handleSendOtp = async () => {
    setError('');
    setInfoMessage('');

    if (!termsAccepted) {
      setError('Please accept the Terms and Conditions to continue.');
      return;
    }

    if (authMethod === 'phone') {
      if (!/^\d{10}$/.test(phoneNumber)) {
        setError('Please enter a valid 10-digit mobile number.');
        return;
      }
    } else {
      const normalized = email.trim().toLowerCase();
      if (!EMAIL_REGEX.test(normalized)) {
        setError('Please enter a valid email address.');
        return;
      }
    }

    setIsLoading(true);
    try {
      if (authMethod === 'phone') {
        const fullPhoneNumber = `${COUNTRY_CODE}${phoneNumber.trim()}`;
        const { error: otpError } = await supabase.auth.signInWithOtp({
          phone: fullPhoneNumber,
        });
        if (otpError) throw otpError;
        posthog.capture('otp_requested', { method: 'phone', country_code: COUNTRY_CODE });
      } else {
        const normalizedEmail = email.trim().toLowerCase();
        const { error: otpError } = await supabase.auth.signInWithOtp({
          email: normalizedEmail,
          options: { shouldCreateUser: true },
        });
        if (otpError) throw otpError;
        posthog.capture('otp_requested', { method: 'email' });
      }

      setOtp('');
      setStep('enter-otp');
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setTimeout(() => otpInputRef.current?.focus(), 200);
    } catch (err: any) {
      Logger.error('OTP send failed', err, { source: 'LoginScreen', authMethod });
      setError(
        err.message ||
          (authMethod === 'phone'
            ? 'Failed to send OTP. Please check the number.'
            : 'Failed to send verification code. Please check your email.')
      );
    } finally {
      setIsLoading(false);
    }
  };

  // --- Core Logic: Resend OTP ---
  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isLoading) return;
    setError('');
    setInfoMessage('');
    setIsLoading(true);

    try {
      if (authMethod === 'phone') {
        const fullPhoneNumber = `${COUNTRY_CODE}${phoneNumber.trim()}`;
        const { error: otpError } = await supabase.auth.signInWithOtp({
          phone: fullPhoneNumber,
        });
        if (otpError) throw otpError;
      } else {
        const normalizedEmail = email.trim().toLowerCase();
        const { error: otpError } = await supabase.auth.signInWithOtp({
          email: normalizedEmail,
          options: { shouldCreateUser: true },
        });
        if (otpError) throw otpError;
      }

      setOtp('');
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setInfoMessage(
        authMethod === 'email'
          ? 'A new 6-digit code has been sent to your email.'
          : 'A new 6-digit OTP has been sent to your mobile number.'
      );
    } catch (err: any) {
      Logger.error('OTP resend failed', err, { source: 'LoginScreen', authMethod });
      setError(err.message || 'Failed to resend OTP. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  // --- Core Logic: Verify OTP ---
  const executeVerification = useCallback(
    async (codeToVerify: string) => {
      if (isVerifyingRef.current) return;
      setError('');
      setInfoMessage('');

      if (!codeToVerify || codeToVerify.length !== 6) {
        setError('Please enter the 6-digit OTP.');
        return;
      }

      isVerifyingRef.current = true;
      setIsLoading(true);

      try {
        const verifyResult =
          authMethod === 'email'
            ? await supabase.auth.verifyOtp({
                email: email.trim().toLowerCase(),
                token: codeToVerify,
                type: 'email',
              })
            : await supabase.auth.verifyOtp({
                phone: `${COUNTRY_CODE}${phoneNumber.trim()}`,
                token: codeToVerify,
                type: 'sms',
              });

        const { data, error: verifyError } = verifyResult;

        if (verifyError) throw verifyError;
        if (!data.session || !data.user) throw new Error('Session creation failed.');

        posthog.identify(data.user.id, {
          $set: {
            phone: data.user.phone ?? '',
            email: data.user.email ?? '',
            auth_provider: authMethod,
          },
          $set_once: { first_login_date: new Date().toISOString() },
        });
        posthog.capture('otp_verified', { user_id: data.user.id, method: authMethod });

        Logger.info('OTP verified successfully. Session established.');
      } catch (err: any) {
        Logger.error('OTP verification failed', err, { source: 'LoginScreen', authMethod });
        setError(err.message || 'Invalid OTP. Please try again.');
        setIsLoading(false);
      } finally {
        isVerifyingRef.current = false;
      }
    },
    [authMethod, email, phoneNumber]
  );

  // --- Auto-submit OTP when 6 digits entered ---
  useEffect(() => {
    if (step === 'enter-otp' && otp.length === 6) {
      executeVerification(otp);
    }
  }, [otp, step, executeVerification]);

  // --- Core Logic: Google Sign-In ---
  const handleGoogleSignIn = async () => {
    setError('');
    setInfoMessage('');

    if (!termsAccepted) {
      setIsTermsModalOpen(true);
      setError('Please accept the Terms and Conditions before signing in.');
      return;
    }

    setIsGoogleLoading(true);
    try {
      const result = await signInWithGoogle();
      if (result.status === 'success') {
        posthog.identify(result.user.id, {
          $set: {
            email: result.user.email ?? '',
            phone: result.user.phone ?? '',
            auth_provider: 'google',
          },
          $set_once: { first_login_date: new Date().toISOString() },
        });
        posthog.capture('google_login_completed', { user_id: result.user.id });
        Logger.info('Google sign-in completed. Session established.');
      }
    } catch (err: any) {
      Logger.error('Google sign-in failed', err, { source: 'LoginScreen' });
      setError(err.message || 'Google sign-in failed. Please try again.');
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleAcceptTerms = () => {
    setTermsAccepted(true);
    setError('');
    setIsTermsModalOpen(false);
  };

  const isSendDisabled =
    !termsAccepted ||
    isLoading ||
    isGoogleLoading ||
    (authMethod === 'phone'
      ? phoneNumber.length < 10
      : !EMAIL_REGEX.test(email.trim().toLowerCase()));

  const destinationLabel =
    authMethod === 'email' ? email.trim().toLowerCase() : `${COUNTRY_CODE} ${phoneNumber}`;

  // --- Render ---
  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            {/* Header Icon */}
            <View style={styles.iconCircle}>
              <Ionicons name="shield-checkmark" size={28} color="#ffffff" />
            </View>

            <Text style={styles.title}>Doctor Verification</Text>
            <Text style={styles.subtitle}>
              This is not for booking an appointment.{'\n'}Your details will be kept private.
            </Text>

            {/* Error Banner */}
            {error !== '' && (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle" size={18} color="#dc2626" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}

            {/* Info Banner */}
            {infoMessage !== '' && (
              <View style={styles.infoBanner}>
                <Ionicons name="checkmark-circle" size={18} color="#16a34a" />
                <Text style={styles.infoText}>{infoMessage}</Text>
              </View>
            )}

            {/* STEP 1: Credential Entry */}
            {step === 'enter-credentials' && (
              <View style={styles.formSection}>
                {/* Google Sign-In */}
                <TouchableOpacity
                  style={[
                    styles.googleButton,
                    (isGoogleLoading || isLoading) && styles.googleButtonDisabled,
                  ]}
                  onPress={handleGoogleSignIn}
                  disabled={isGoogleLoading || isLoading}
                  activeOpacity={0.8}
                  testID="doctor-google-signin-button"
                >
                  {isGoogleLoading ? (
                    <ActivityIndicator size="small" color={TEAL} />
                  ) : (
                    <>
                      <Ionicons name="logo-google" size={20} color="#EA4335" />
                      <Text style={styles.googleButtonText}>Continue with Google</Text>
                    </>
                  )}
                </TouchableOpacity>

                {/* Divider */}
                <View style={styles.dividerRow}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>or sign in with OTP</Text>
                  <View style={styles.dividerLine} />
                </View>

                {/* Method Selector */}
                <View style={styles.segmentedControl}>
                  <TouchableOpacity
                    style={[
                      styles.segmentButton,
                      authMethod === 'phone' && styles.segmentButtonActive,
                    ]}
                    onPress={() => switchMethod('phone')}
                    disabled={isLoading || isGoogleLoading}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="call-outline"
                      size={16}
                      color={authMethod === 'phone' ? TEAL_DARK : '#64748b'}
                    />
                    <Text
                      style={[
                        styles.segmentText,
                        authMethod === 'phone' && styles.segmentTextActive,
                      ]}
                    >
                      Phone
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.segmentButton,
                      authMethod === 'email' && styles.segmentButtonActive,
                    ]}
                    onPress={() => switchMethod('email')}
                    disabled={isLoading || isGoogleLoading}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="mail-outline"
                      size={16}
                      color={authMethod === 'email' ? TEAL_DARK : '#64748b'}
                    />
                    <Text
                      style={[
                        styles.segmentText,
                        authMethod === 'email' && styles.segmentTextActive,
                      ]}
                    >
                      Email OTP
                    </Text>
                  </TouchableOpacity>
                </View>

                {authMethod === 'phone' ? (
                  <>
                    <Text style={styles.inputLabel}>Mobile Number</Text>
                    <View style={styles.phoneInputRow}>
                      <View style={styles.countryCodeBox}>
                        <Text style={styles.countryCodeText}>{COUNTRY_CODE}</Text>
                      </View>
                      <TextInput
                        style={styles.phoneInput}
                        placeholder="Enter 10-digit number"
                        placeholderTextColor="#a0aec0"
                        keyboardType="number-pad"
                        maxLength={10}
                        value={phoneNumber}
                        onChangeText={(val) => setPhoneNumber(val.replace(/\D/g, ''))}
                      />
                    </View>
                  </>
                ) : (
                  <>
                    <Text style={styles.inputLabel}>Email Address</Text>
                    <View style={styles.phoneInputRow}>
                      <View style={styles.emailIconBox}>
                        <Ionicons name="mail-outline" size={18} color="#94a3b8" />
                      </View>
                      <TextInput
                        style={styles.phoneInput}
                        placeholder="doctor@clinic.com"
                        placeholderTextColor="#a0aec0"
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        autoComplete="email"
                        value={email}
                        onChangeText={setEmail}
                      />
                    </View>
                  </>
                )}

                {/* Terms Checkbox */}
                <TouchableOpacity
                  style={styles.termsRow}
                  onPress={() => {
                    if (termsAccepted) {
                      setTermsAccepted(false);
                    } else {
                      setIsTermsModalOpen(true);
                    }
                  }}
                  activeOpacity={0.7}
                >
                  <View style={[styles.checkbox, termsAccepted && styles.checkboxChecked]}>
                    {termsAccepted && <Ionicons name="checkmark" size={14} color="#ffffff" />}
                  </View>
                  <Text style={styles.termsText}>
                    I agree to the{' '}
                    <Text
                      style={styles.termsLink}
                      onPress={() => setIsTermsModalOpen(true)}
                    >
                      Terms and Conditions
                    </Text>
                  </Text>
                </TouchableOpacity>

                {/* Send OTP Button */}
                <TouchableOpacity
                  style={[
                    styles.primaryButton,
                    isSendDisabled && styles.primaryButtonDisabled,
                  ]}
                  onPress={handleSendOtp}
                  disabled={isSendDisabled}
                  activeOpacity={0.8}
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
            )}

            {/* STEP 2: OTP Verification */}
            {step === 'enter-otp' && (
              <View style={styles.formSection}>
                <Text style={styles.otpPrompt}>
                  Enter the 6-digit code sent to{'\n'}
                  <Text style={styles.otpPhoneHighlight}>{destinationLabel}</Text>
                </Text>

                <TextInput
                  ref={otpInputRef}
                  style={styles.otpInput}
                  placeholder="------"
                  placeholderTextColor="#cbd5e1"
                  keyboardType="number-pad"
                  maxLength={6}
                  value={otp}
                  onChangeText={(val) => setOtp(val.replace(/\D/g, ''))}
                  textContentType="oneTimeCode"
                  autoComplete={authMethod === 'phone' ? 'sms-otp' : 'one-time-code'}
                />

                {/* Verify Button */}
                <TouchableOpacity
                  style={[
                    styles.primaryButton,
                    (isLoading || otp.length !== 6) && styles.primaryButtonDisabled,
                  ]}
                  onPress={() => executeVerification(otp)}
                  disabled={isLoading || otp.length !== 6}
                  activeOpacity={0.8}
                >
                  {isLoading ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text style={styles.primaryButtonText}>Confirm & Verify</Text>
                  )}
                </TouchableOpacity>

                {/* Resend OTP */}
                <View style={styles.resendRow}>
                  <Text style={styles.resendLabel}>Didn't receive code?</Text>
                  <TouchableOpacity
                    onPress={handleResendOtp}
                    disabled={isLoading || resendCooldown > 0}
                  >
                    <Text
                      style={[
                        styles.resendLink,
                        resendCooldown > 0 && styles.resendLinkDisabled,
                      ]}
                    >
                      {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Change Credential Link */}
                <TouchableOpacity
                  style={styles.changeNumberButton}
                  onPress={() => {
                    setStep('enter-credentials');
                    setOtp('');
                    setError('');
                    setInfoMessage('');
                  }}
                >
                  <Text style={styles.changeNumberText}>
                    {authMethod === 'email' ? 'Change Email' : 'Change Number'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Terms & Conditions Modal */}
      <TermsModal
        visible={isTermsModalOpen}
        onClose={() => setIsTermsModalOpen(false)}
        onAccept={handleAcceptTerms}
      />
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Terms & Conditions Modal
// ---------------------------------------------------------------------------
function TermsModal({
  visible,
  onClose,
  onAccept,
}: {
  visible: boolean;
  onClose: () => void;
  onAccept: () => void;
}) {
  return (
    <Modal visible={visible} animationType="slide" transparent>
      <Screen isModal={true} style={{ backgroundColor: '#f4f4f4' }}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Terms and Conditions</Text>

            <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
              <Text style={styles.modalBody}>
                Welcome to Breathy. By using our platform, you agree to the following terms:
              </Text>
              <Text style={styles.modalSectionTitle}>1. Data Collection and Usage</Text>
              <Text style={styles.modalBody}>
                To provide personalized recommendations and improve our services, we will
                securely collect data about your usage patterns, location, and behavior. Your
                data is our top priority, and we use highly secure data centers to protect it.
              </Text>
              <Text style={styles.modalSectionTitle}>2. Verification</Text>
              <Text style={styles.modalBody}>
                You agree to receive SMS or email verification messages for authentication
                purposes. We may also use location services to ensure the security of your
                account.
              </Text>
              <Text style={styles.modalSectionTitle}>3. User Responsibility</Text>
              <Text style={styles.modalBody}>
                You are responsible for maintaining the confidentiality of your account and for
                all activities that occur under your account.
              </Text>
              <Text style={[styles.modalBody, { marginTop: 16 }]}>
                Our team is relentlessly working to serve you best and ensure your data is safe.
              </Text>
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalDeclineButton} onPress={onClose}>
                <Text style={styles.modalDeclineText}>Decline</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalAcceptButton} onPress={onAccept}>
                <Text style={styles.modalAcceptText}>Accept</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Screen>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
const TEAL = '#14b8a6';
const TEAL_DARK = '#0d9488';

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f0fdf4',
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

  // --- Card ---
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    paddingHorizontal: 24,
    paddingVertical: 32,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 24,
    elevation: 8,
  },

  // --- Header ---
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: TEAL,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#1e293b',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 13,
    color: '#94a3b8',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 8,
  },

  // --- Error & Info ---
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef2f2',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 12,
    width: '100%',
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: '#dc2626',
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f0fdf4',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 12,
    width: '100%',
    gap: 8,
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    color: '#16a34a',
  },

  // --- Form ---
  formSection: {
    width: '100%',
    marginTop: 16,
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
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  googleButtonDisabled: {
    opacity: 0.6,
  },
  googleButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1e293b',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginVertical: 16,
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#e2e8f0',
  },
  dividerText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94a3b8',
  },
  segmentedControl: {
    flexDirection: 'row',
    width: '100%',
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    padding: 4,
    gap: 4,
    marginBottom: 16,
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
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#64748b',
  },
  segmentTextActive: {
    color: '#0f172a',
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 8,
  },
  phoneInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    overflow: 'hidden',
  },
  countryCodeBox: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    backgroundColor: '#f1f5f9',
    borderRightWidth: 1,
    borderRightColor: '#e2e8f0',
  },
  countryCodeText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#334155',
  },
  emailIconBox: {
    paddingLeft: 14,
  },
  phoneInput: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 16,
    color: '#1e293b',
  },

  // --- Terms ---
  termsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 18,
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#cbd5e1',
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxChecked: {
    backgroundColor: TEAL,
    borderColor: TEAL,
  },
  termsText: {
    flex: 1,
    fontSize: 13,
    color: '#64748b',
  },
  termsLink: {
    color: TEAL,
    fontWeight: '600',
  },

  // --- Button ---
  primaryButton: {
    marginTop: 20,
    backgroundColor: TEAL,
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: 'center',
    width: '100%',
  },
  primaryButtonDisabled: {
    backgroundColor: '#94d5cd',
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },

  // --- OTP Step ---
  otpPrompt: {
    fontSize: 15,
    color: '#475569',
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 22,
  },
  otpPhoneHighlight: {
    fontWeight: '700',
    color: '#1e293b',
  },
  otpInput: {
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    paddingVertical: 16,
    paddingHorizontal: 20,
    fontSize: 24,
    fontWeight: '600',
    textAlign: 'center',
    letterSpacing: 12,
    color: '#1e293b',
  },
  resendRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 18,
    gap: 8,
  },
  resendLabel: {
    fontSize: 14,
    color: '#64748b',
  },
  resendLink: {
    fontSize: 14,
    fontWeight: '700',
    color: TEAL,
  },
  resendLinkDisabled: {
    color: '#94a3b8',
  },
  changeNumberButton: {
    marginTop: 14,
    alignItems: 'center',
  },
  changeNumberText: {
    fontSize: 14,
    color: TEAL,
    fontWeight: '600',
  },

  // --- Terms Modal ---
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 24,
    maxHeight: '80%',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#1e293b',
    marginBottom: 16,
  },
  modalScroll: {
    marginBottom: 20,
  },
  modalSectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
    marginTop: 16,
    marginBottom: 6,
  },
  modalBody: {
    fontSize: 13,
    color: '#64748b',
    lineHeight: 20,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
  },
  modalDeclineButton: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
  },
  modalDeclineText: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: '600',
  },
  modalAcceptButton: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: TEAL,
  },
  modalAcceptText: {
    fontSize: 14,
    color: '#ffffff',
    fontWeight: '700',
  },
});
