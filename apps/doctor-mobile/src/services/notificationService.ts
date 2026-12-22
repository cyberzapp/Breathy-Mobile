import { Platform } from 'react-native';
import { supabase } from '../lib/supabaseClient';
import { Logger } from '../utils/logger';

export async function registerDeviceToken(userId: string, token: string) {
  try {
    // Preferred RLS-safe path: register_device_token RPC
    const { error: rpcError } = await supabase.rpc('register_device_token', {
      p_token: token,
      p_device_type: Platform.OS,
    });

    if (!rpcError) return;

    // Fallback if RPC is not yet deployed in the target environment
    const { error } = await supabase
      .from('user_devices')
      .upsert(
        { user_id: userId, device_token: token, created_at: new Date().toISOString() },
        { onConflict: 'device_token' }
      );

    if (error && error.code === '42P10') {
      const { data } = await supabase
        .from('user_devices')
        .select('id')
        .eq('device_token', token)
        .maybeSingle();
      if (!data) {
        await supabase.from('user_devices').insert({ user_id: userId, device_token: token });
      } else {
        await supabase.from('user_devices').update({ user_id: userId }).eq('id', data.id);
      }
      return;
    }

    if (error) throw error;
  } catch (error) {
    Logger.error('Device token registration failed', error, { source: 'notificationService' });
  }
}

export async function unregisterDeviceToken(token: string) {
  try {
    const { error } = await supabase
      .from('user_devices')
      .delete()
      .eq('device_token', token);

    if (error) throw error;
  } catch (error) {
    Logger.error('Device token unregistration failed', error, { source: 'notificationService' });
  }
}
