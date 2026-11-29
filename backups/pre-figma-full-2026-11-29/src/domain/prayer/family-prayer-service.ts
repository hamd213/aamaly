import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import type {
  FamilyPrayerCheckin,
  FamilyPrayerGroup,
  FamilyPrayerMember,
  FamilyPrayerNudge,
  FamilyPrivacyLevel,
  PrayerKey,
} from './types';

export type FamilyGroupBundle = {
  group: FamilyPrayerGroup;
  members: FamilyPrayerMember[];
  checkins: FamilyPrayerCheckin[];
  nudges: FamilyPrayerNudge[];
  currentUserId: string;
};

function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(buf, b => chars[b % chars.length]).join('');
}

export async function getAuthenticatedUserId(): Promise<{ id: string; email: string } | null> {
  const { data } = await supabase.auth.getUser();
  if (!data.user?.id) return null;
  return { id: data.user.id, email: data.user.email || '' };
}

export async function loadMyFamilyGroups(dayKey: string): Promise<{
  bundles: FamilyGroupBundle[];
  userId: string | null;
  schemaMissing?: boolean;
  error?: string;
}> {
  const auth = await getAuthenticatedUserId();
  if (!auth) return { bundles: [], userId: null };

  const membershipsRes = await supabase
    .from('prayer_family_members')
    .select('group_id,user_id,display_name,role,privacy_level,consent_given,joined_at')
    .eq('user_id', auth.id);

  if (membershipsRes.error) {
    const code = membershipsRes.error.code || '';
    const msg = membershipsRes.error.message || '';
    if (code === '42P01' || /does not exist|relation/i.test(msg)) {
      return { bundles: [], userId: auth.id, schemaMissing: true };
    }
    return { bundles: [], userId: auth.id, error: msg };
  }

  const myMemberships = (membershipsRes.data as FamilyPrayerMember[]) || [];
  if (myMemberships.length === 0) return { bundles: [], userId: auth.id };

  const bundles: FamilyGroupBundle[] = [];
  for (const m of myMemberships) {
    const [groupRes, allMembersRes, checkinsRes, nudgesRes] = await Promise.all([
      supabase.from('prayer_family_groups').select('id,name,invite_code,owner_id,created_at').eq('id', m.group_id).maybeSingle(),
      supabase.from('prayer_family_members').select('group_id,user_id,display_name,role,privacy_level,consent_given,joined_at').eq('group_id', m.group_id),
      supabase.from('prayer_family_checkins').select('group_id,user_id,day_key,prayers_done,completed_count,updated_at').eq('group_id', m.group_id).eq('day_key', dayKey),
      supabase.from('prayer_family_nudges').select('id,group_id,sender_id,sender_name,recipient_id,prayer_key,message,created_at').eq('group_id', m.group_id).order('created_at', { ascending: false }).limit(12),
    ]);
    if (!groupRes.data) continue;
    bundles.push({
      group: groupRes.data as FamilyPrayerGroup,
      members: (allMembersRes.data as FamilyPrayerMember[]) || [],
      checkins: (checkinsRes.data as FamilyPrayerCheckin[]) || [],
      nudges: (nudgesRes.data as FamilyPrayerNudge[]) || [],
      currentUserId: auth.id,
    });
  }

  return { bundles, userId: auth.id };
}

export async function createFamilyPrayerGroup(params: {
  groupName: string;
  displayName: string;
  privacyLevel: FamilyPrivacyLevel;
}): Promise<{ group?: FamilyPrayerGroup; error?: string }> {
  const auth = await getAuthenticatedUserId();
  if (!auth) return { error: 'يرجى تسجيل الدخول أولًا لإنشاء مجموعة عائلية.' };

  const cleanGroup = params.groupName.trim().slice(0, 60);
  const cleanDisplay = params.displayName.trim().slice(0, 50);
  if (!cleanGroup || !cleanDisplay) return { error: 'يرجى إدخال اسم المجموعة واسمك الظاهر للعائلة.' };

  const inviteCode = generateInviteCode();
  const groupRes = await supabase
    .from('prayer_family_groups')
    .insert({
      name: cleanGroup,
      invite_code: inviteCode,
      owner_id: auth.id,
    })
    .select('id,name,invite_code,owner_id,created_at')
    .single();

  if (groupRes.error || !groupRes.data) {
    return { error: groupRes.error?.message || 'تعذر إنشاء المجموعة العائلية.' };
  }

  const group = groupRes.data as FamilyPrayerGroup;
  const memberRes = await supabase.from('prayer_family_members').insert({
    group_id: group.id,
    user_id: auth.id,
    display_name: cleanDisplay,
    role: 'owner',
    privacy_level: params.privacyLevel,
    consent_given: true,
    joined_at: new Date().toISOString(),
  });

  if (memberRes.error) {
    return { error: memberRes.error.message };
  }
  return { group };
}

export async function joinFamilyPrayerGroup(params: {
  inviteCode: string;
  displayName: string;
  privacyLevel: FamilyPrivacyLevel;
  consentGiven: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const auth = await getAuthenticatedUserId();
  if (!auth) return { ok: false, error: 'يرجى تسجيل الدخول أولًا للانضمام لمجموعة عائلية.' };
  if (!params.consentGiven) return { ok: false, error: 'يجب تأكيد الموافقة الصريحة على مشاركة حالتك حسب مستوى الخصوصية المختار.' };

  const code = params.inviteCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const cleanDisplay = params.displayName.trim().slice(0, 50);
  if (code.length < 6 || !cleanDisplay) return { ok: false, error: 'رمز الدعوة غير صالح أو الاسم فارغ.' };

  if (isSupabaseConfigured) {
    const rpcRes = await supabase.rpc('join_prayer_family_by_code', {
      p_invite_code: code,
      p_display_name: cleanDisplay,
      p_privacy_level: params.privacyLevel,
    });
    if (rpcRes.error) {
      return { ok: false, error: rpcRes.error.message || 'تعذر الانضمام برمز الدعوة المحدد.' };
    }
    return { ok: true };
  }

  // Local preview mode fallback
  const groupRes = await supabase.from('prayer_family_groups').select('id').eq('invite_code', code).maybeSingle();
  const group = groupRes.data as { id?: string } | null;
  if (!group?.id) return { ok: false, error: 'لم يتم العثور على مجموعة بهذا الرمز.' };

  const ins = await supabase.from('prayer_family_members').insert({
    group_id: group.id,
    user_id: auth.id,
    display_name: cleanDisplay,
    role: 'member',
    privacy_level: params.privacyLevel,
    consent_given: true,
    joined_at: new Date().toISOString(),
  });
  return ins.error ? { ok: false, error: ins.error.message } : { ok: true };
}

export async function updateFamilyMemberPrivacy(
  groupId: string,
  privacyLevel: FamilyPrivacyLevel,
): Promise<{ ok: boolean; error?: string }> {
  const auth = await getAuthenticatedUserId();
  if (!auth) return { ok: false, error: 'غير مصرح.' };
  const res = await supabase
    .from('prayer_family_members')
    .update({ privacy_level: privacyLevel })
    .eq('group_id', groupId)
    .eq('user_id', auth.id);
  return res.error ? { ok: false, error: res.error.message } : { ok: true };
}

export async function leaveFamilyPrayerGroup(groupId: string): Promise<{ ok: boolean; error?: string }> {
  const auth = await getAuthenticatedUserId();
  if (!auth) return { ok: false, error: 'غير مصرح.' };
  const res = await supabase
    .from('prayer_family_members')
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', auth.id);
  return res.error ? { ok: false, error: res.error.message } : { ok: true };
}

export async function syncMyFamilyCheckin(params: {
  groupId: string;
  dayKey: string;
  prayersDone: PrayerKey[];
  privacyLevel: FamilyPrivacyLevel;
}): Promise<{ ok: boolean; error?: string }> {
  const auth = await getAuthenticatedUserId();
  if (!auth) return { ok: false, error: 'غير مصرح.' };

  const visiblePrayers = params.privacyLevel === 'detailed' ? params.prayersDone : [];
  const visibleCount = params.privacyLevel === 'private' ? 0 : params.prayersDone.length;

  const existing = await supabase
    .from('prayer_family_checkins')
    .select('group_id,user_id,day_key')
    .eq('group_id', params.groupId)
    .eq('user_id', auth.id)
    .eq('day_key', params.dayKey)
    .maybeSingle();

  const row = {
    group_id: params.groupId,
    user_id: auth.id,
    day_key: params.dayKey,
    prayers_done: visiblePrayers,
    completed_count: visibleCount,
    updated_at: new Date().toISOString(),
  };

  const res = existing.data
    ? await supabase
        .from('prayer_family_checkins')
        .update(row)
        .eq('group_id', params.groupId)
        .eq('user_id', auth.id)
        .eq('day_key', params.dayKey)
    : await supabase.from('prayer_family_checkins').insert(row);

  return res.error ? { ok: false, error: res.error.message } : { ok: true };
}

export async function sendFamilyPrayerNudge(params: {
  groupId: string;
  senderName: string;
  prayerKey: PrayerKey;
  message: string;
}): Promise<{ ok: boolean; error?: string }> {
  const auth = await getAuthenticatedUserId();
  if (!auth) return { ok: false, error: 'غير مصرح.' };
  const cleanMsg = params.message.trim().slice(0, 180);
  if (!cleanMsg) return { ok: false, error: 'اكتب رسالة تذكير لطيفة أولًا.' };

  const res = await supabase.from('prayer_family_nudges').insert({
    group_id: params.groupId,
    sender_id: auth.id,
    sender_name: params.senderName.trim().slice(0, 50),
    recipient_id: null,
    prayer_key: params.prayerKey,
    message: cleanMsg,
    created_at: new Date().toISOString(),
  });
  return res.error ? { ok: false, error: res.error.message } : { ok: true };
}
