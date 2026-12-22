// ---------------------------------------------------------------------------
// WelcomeOnboardingScreen — Phase 1 Doctor Profile Creation
// ---------------------------------------------------------------------------
// Collects prefix, full name, and optional mobile number (no OTP required)
// and creates the parent row in the `doctors` table via:
//   POST /api/doctors/me/profile
// Prefills name/prefix/email/avatar/phone from Supabase Auth metadata when
// available (Google OAuth, Email OTP, or Phone OTP).
// ---------------------------------------------------------------------------

import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  Keyboard,
  Animated,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useColors } from '../hooks/useColors';
import { useAuthStore } from '../store/authStore';
import { createDoctorProfile } from '../services/profileService';
import {
  extractIndianLocalPhone,
  normalizeDoctorPhone,
  splitDoctorPrefix,
} from '../utils/phone';
import ErrorModal from '../components/ui/ErrorModal';

export default function WelcomeOnboardingScreen() {
  const c = useColors();
  const fetchProfileStatus = useAuthStore((s) => s.fetchProfileStatus);
  const session = useAuthStore((s) => s.session);

  const rawOAuthName =
    (session?.user?.user_metadata?.full_name as string | undefined) ||
    (session?.user?.user_metadata?.name as string | undefined) ||
    '';
  const parsedName = splitDoctorPrefix(rawOAuthName);
  const initialPhone = extractIndianLocalPhone(session?.user?.phone);
  const authEmail = session?.user?.email || null;
  const googleAvatar =
    (session?.user?.user_metadata?.avatar_url as string | undefined) ||
    (session?.user?.user_metadata?.picture as string | undefined) ||
    null;

  const [prefix, setPrefix] = useState<string>(parsedName.prefix);
  const [fullName, setFullName] = useState<string>(parsedName.name);
  const [phoneNo, setPhoneNo] = useState<string>(initialPhone);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const keyboardHeight = React.useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      Animated.timing(keyboardHeight, {
        toValue: e.endCoordinates.height,
        duration: e.duration || 250,
        useNativeDriver: false,
      }).start();
    });

    const hideSub = Keyboard.addListener(hideEvent, (e) => {
      Animated.timing(keyboardHeight, {
        toValue: 0,
        duration: e?.duration || 250,
        useNativeDriver: false,
      }).start();
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [keyboardHeight]);

  const phoneCheck = normalizeDoctorPhone(phoneNo);
  const isPhoneValid = !phoneCheck.error;
  const isValid = fullName.trim().length > 2 && isPhoneValid;

  const handleCreateProfile = async () => {
    if (fullName.trim().length <= 2) return;
    if (phoneCheck.error) {
      setErrorMessage(phoneCheck.error);
      return;
    }

    setIsLoading(true);
    try {
      await createDoctorProfile({
        prefix,
        fullName: fullName.trim(),
        phone_no: phoneCheck.value,
        email: authEmail,
        profile_photo_url: googleAvatar,
      });

      await fetchProfileStatus();
    } catch (error: any) {
      const msg = (error?.message || '').toLowerCase();
      // Only treat existing-profile conflict as "already created";
      // duplicate-phone conflicts must surface directly to the doctor.
      if (msg.includes('doctor profile already exists') || msg.includes('profile already exists')) {
        await fetchProfileStatus();
      } else {
        setErrorMessage(
          error?.message || 'An error occurred while creating your profile. Please try again.'
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: c.bg }]}>
      <Animated.View style={[styles.container, { paddingBottom: keyboardHeight }]}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Hero Section */}
          <View style={styles.hero}>
            <View style={[styles.iconCircle, { backgroundColor: '#ccfbf1' }]}>
              <Ionicons name="medkit-outline" size={40} color="#14b8a6" />
            </View>

            <Text style={[styles.title, { color: c.text }]}>Welcome to Breathy</Text>
            <Text style={[styles.subtitle, { color: c.textSecondary }]}>
              Let's create your professional profile to get you started.
            </Text>
          </View>

          {/* Form Card */}
          <View style={[styles.card, { backgroundColor: c.card, borderColor: c.borderMedium }]}>
            {/* Prefix Selector */}
            <Text style={[styles.label, { color: c.textSecondary }]}>Prefix</Text>
            <View style={styles.prefixRow}>
              {['Dr.', 'Prof.'].map((p) => (
                <TouchableOpacity
                  key={p}
                  style={[
                    styles.prefixBtn,
                    { borderColor: prefix === p ? '#14b8a6' : c.borderMedium },
                    prefix === p && styles.prefixBtnActive,
                  ]}
                  onPress={() => setPrefix(p)}
                  disabled={isLoading}
                >
                  <Text
                    style={[
                      styles.prefixText,
                      { color: prefix === p ? '#fff' : c.textSecondary },
                    ]}
                  >
                    {p}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Full Name Input */}
            <Text style={[styles.label, { color: c.textSecondary, marginTop: 20 }]}>Full Name</Text>
            <View
              style={[
                styles.inputWrapper,
                {
                  backgroundColor: c.input,
                  borderColor: fullName.trim().length > 2 ? '#10b981' : c.borderMedium,
                },
              ]}
            >
              <Ionicons
                name="person-outline"
                size={20}
                color={fullName.trim().length > 2 ? '#10b981' : c.textTertiary}
                style={styles.inputIcon}
              />
              <TextInput
                style={[styles.input, { color: c.text }]}
                placeholder="e.g., Anirban Banerjee"
                placeholderTextColor={c.textTertiary}
                value={fullName}
                onChangeText={setFullName}
                editable={!isLoading}
                autoCapitalize="words"
                returnKeyType="next"
              />
              {fullName.trim().length > 2 && (
                <Ionicons name="checkmark-circle" size={20} color="#10b981" />
              )}
            </View>

            {/* Optional Mobile Number (No OTP Required) */}
            <View style={styles.labelRow}>
              <Text style={[styles.label, { color: c.textSecondary, marginBottom: 0 }]}>
                Mobile Number
              </Text>
              <Text style={[styles.optionalBadge, { color: c.textTertiary }]}>
                Optional • No OTP needed
              </Text>
            </View>
            <View
              style={[
                styles.phoneWrapper,
                {
                  backgroundColor: c.input,
                  borderColor:
                    phoneNo.length === 10
                      ? '#10b981'
                      : phoneNo.length > 0 && !isPhoneValid
                      ? c.error
                      : c.borderMedium,
                },
              ]}
            >
              <View style={[styles.phonePrefix, { borderRightColor: c.borderMedium }]}>
                <Text style={[styles.phonePrefixText, { color: c.text }]}>+91</Text>
              </View>
              <TextInput
                style={[styles.phoneInput, { color: c.text }]}
                placeholder="10-digit mobile number"
                placeholderTextColor={c.textTertiary}
                keyboardType="phone-pad"
                maxLength={10}
                value={phoneNo}
                onChangeText={(val) => setPhoneNo(val.replace(/\D/g, ''))}
                editable={!isLoading}
                returnKeyType="done"
                onSubmitEditing={handleCreateProfile}
              />
              {phoneNo.length === 10 && (
                <Ionicons
                  name="checkmark-circle"
                  size={20}
                  color="#10b981"
                  style={{ marginRight: 12 }}
                />
              )}
            </View>
            <Text style={[styles.helperText, { color: c.textTertiary }]}>
              Add a mobile number for clinic coordination, or skip and add it later in Profile & Settings.
            </Text>
          </View>

          {/* Submit Button */}
          <TouchableOpacity
            style={[
              styles.submitBtn,
              isValid ? { backgroundColor: '#14b8a6' } : { backgroundColor: c.borderMedium },
            ]}
            disabled={!isValid || isLoading}
            onPress={handleCreateProfile}
            activeOpacity={0.8}
          >
            {isLoading ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <>
                <Text style={styles.submitText}>Create My Profile</Text>
                <Ionicons name="arrow-forward" size={20} color="#fff" style={{ marginLeft: 8 }} />
              </>
            )}
          </TouchableOpacity>
        </ScrollView>
      </Animated.View>
      <ErrorModal
        visible={!!errorMessage}
        message={errorMessage || ''}
        onClose={() => setErrorMessage(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 24,
  },
  hero: {
    alignItems: 'center',
    marginBottom: 32,
  },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    marginBottom: 8,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
    paddingHorizontal: 16,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 24,
    marginBottom: 28,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 3,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 20,
    marginBottom: 8,
  },
  optionalBadge: {
    fontSize: 12,
    fontWeight: '500',
  },
  prefixRow: {
    flexDirection: 'row',
    gap: 12,
  },
  prefixBtn: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  prefixBtnActive: {
    backgroundColor: '#14b8a6',
    borderColor: '#14b8a6',
  },
  prefixText: {
    fontSize: 16,
    fontWeight: '700',
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
  },
  inputIcon: {
    marginRight: 12,
  },
  input: {
    flex: 1,
    fontSize: 16,
    height: '100%',
  },
  phoneWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  phonePrefix: {
    paddingHorizontal: 14,
    height: '100%',
    justifyContent: 'center',
    borderRightWidth: 1,
  },
  phonePrefixText: {
    fontSize: 15,
    fontWeight: '600',
  },
  phoneInput: {
    flex: 1,
    height: '100%',
    paddingHorizontal: 14,
    fontSize: 16,
  },
  helperText: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 8,
  },
  submitBtn: {
    flexDirection: 'row',
    height: 56,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#14b8a6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  submitText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
});
