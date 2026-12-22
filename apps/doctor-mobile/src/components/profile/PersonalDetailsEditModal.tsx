import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { updatePersonalDetails, updateAdditionalDetails } from '../../services/profileService';
import { useAuthStore } from '../../store/authStore';
import { extractIndianLocalPhone, normalizeDoctorPhone } from '../../utils/phone';

// INDUSTRY STANDARD: Import the deterministic wrapper
import KeyboardAwareModal from '../ui/KeyboardAwareModal';
import ErrorModal from '../ui/ErrorModal';

const BRAND = '#22ae9e';

interface Props {
  visible: boolean;
  onClose: () => void;
  onSuccess?: (msg: string) => void;
  profile: any;
}

export default function PersonalDetailsEditModal({ visible, onClose, onSuccess, profile }: Props) {
  const fetchProfile = useAuthStore((s) => s.fetchProfileStatus);

  const [about, setAbout] = useState(profile?.about || '');
  const [phoneNo, setPhoneNo] = useState(extractIndianLocalPhone(profile?.phone_no));
  const [email, setEmail] = useState(profile?.email || '');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSave = async () => {
    const phoneCheck = normalizeDoctorPhone(phoneNo);
    if (phoneCheck.error) {
      setErrorMessage(phoneCheck.error);
      return;
    }

    const trimmedEmail = email.trim().toLowerCase();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage('Please enter a valid email address, or leave it blank.');
      return;
    }

    setIsSaving(true);
    try {
      await updatePersonalDetails({
        about,
        profile_photo_url: profile?.profile_photo_url,
      });

      await updateAdditionalDetails({
        phone_no: phoneCheck.value,
        email: trimmedEmail || null,
      });

      await fetchProfile(true);

      if (onSuccess) {
        onSuccess('Details updated successfully!');
      } else {
        onClose();
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to update details. Please try again later.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <KeyboardAwareModal visible={visible} onClose={onClose} title="Edit Personal & Contact Details">
        {/* Mobile Number (Optional, No OTP required) */}
        <View style={styles.labelRow}>
          <Text style={styles.label}>Mobile Number</Text>
          <Text style={styles.optionalNote}>Optional • No OTP required</Text>
        </View>
        <View style={styles.phoneRow}>
          <View style={styles.phonePrefix}>
            <Text style={styles.phonePrefixText}>+91</Text>
          </View>
          <TextInput
            style={styles.phoneInput}
            value={phoneNo}
            onChangeText={(val) => setPhoneNo(val.replace(/\D/g, ''))}
            placeholder="10-digit mobile number"
            placeholderTextColor="#94a3b8"
            keyboardType="phone-pad"
            maxLength={10}
            editable={!isSaving}
          />
        </View>

        {/* Email Address */}
        <Text style={[styles.label, { marginTop: 16 }]}>Email Address</Text>
        <TextInput
          style={styles.singleInput}
          value={email}
          onChangeText={setEmail}
          placeholder="doctor@example.com"
          placeholderTextColor="#94a3b8"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!isSaving}
        />

        {/* About Me / Bio */}
        <Text style={[styles.label, { marginTop: 16 }]}>About Me / Bio</Text>
        <TextInput
          style={styles.textArea}
          value={about}
          onChangeText={setAbout}
          placeholder="Write a brief bio about yourself, your experience, and your practice..."
          placeholderTextColor="#94a3b8"
          multiline
          numberOfLines={6}
          textAlignVertical="top"
          autoCorrect={false}
          editable={!isSaving}
        />

        {/* Footer */}
        <View style={styles.footer}>
          <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={isSaving}>
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.saveBtn, isSaving && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={isSaving}
          >
            {isSaving ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <Text style={styles.saveText}>Save Details</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAwareModal>
      <ErrorModal
        visible={!!errorMessage}
        message={errorMessage || ''}
        onClose={() => setErrorMessage(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  label: { fontSize: 14, fontWeight: '600', color: '#475569', marginBottom: 8 },
  optionalNote: { fontSize: 12, color: '#64748b' },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    backgroundColor: '#fafafa',
    overflow: 'hidden',
    height: 48,
  },
  phonePrefix: {
    paddingHorizontal: 14,
    height: '100%',
    justifyContent: 'center',
    borderRightWidth: 1,
    borderRightColor: '#e2e8f0',
    backgroundColor: '#f1f5f9',
  },
  phonePrefixText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
  },
  phoneInput: {
    flex: 1,
    paddingHorizontal: 14,
    fontSize: 15,
    color: '#1e293b',
  },
  singleInput: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 48,
    fontSize: 15,
    color: '#1e293b',
    backgroundColor: '#fafafa',
  },
  textArea: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 14,
    color: '#1e293b',
    backgroundColor: '#fafafa',
    minHeight: 140,
    lineHeight: 22,
  },
  footer: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
  },
  cancelText: { fontSize: 14, fontWeight: '600', color: '#64748b' },
  saveBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: BRAND,
    alignItems: 'center',
  },
  saveText: { fontSize: 14, fontWeight: '700', color: '#ffffff' },
});
