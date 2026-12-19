import 'dotenv/config';
import { supabaseAdmin } from '../lib/supabase';

const DEMO_USERS = [
  {
    email: process.env.DEMO_OWNER_EMAIL ?? 'owner@quickxerox.local',
    password: process.env.DEMO_OWNER_PASSWORD ?? 'DemoOwner@123',
    fullName: 'Demo Shop Owner',
    phone: '9876543210',
    role: 'SHOP_OWNER' as const,
  },
  {
    email: process.env.DEMO_ADMIN_EMAIL ?? 'admin@quickxerox.local',
    password: process.env.DEMO_ADMIN_PASSWORD ?? 'DemoAdmin@123456',
    fullName: 'Demo Platform Admin',
    phone: '9876543211',
    role: 'PLATFORM_ADMIN' as const,
  },
];

async function seedDemoUsers(): Promise<void> {
  for (const u of DEMO_USERS) {
    const { data: listData } = await supabaseAdmin.auth.admin.listUsers();
    const existing = listData?.users?.find((usr) => usr.email === u.email);

    let userId: string;
    if (existing) {
      userId = existing.id;
      const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        password: u.password,
        email_confirm: true,
        user_metadata: { full_name: u.fullName, phone: u.phone },
      });
      if (updErr) {
        console.error(`Failed to update ${u.email}:`, updErr.message);
        process.exit(1);
      }
      console.log(`Updated existing auth user ${u.email}`);
    } else {
      const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
        email: u.email,
        password: u.password,
        email_confirm: true,
        user_metadata: { full_name: u.fullName, phone: u.phone },
      });
      if (error || !created.user) {
        console.error(`Failed to create ${u.email}:`, error?.message);
        process.exit(1);
      }
      userId = created.user.id;
      console.log(`Created auth user ${u.email}`);
    }

    const { error: profErr } = await supabaseAdmin.from('profiles').upsert({
      id: userId,
      full_name: u.fullName,
      email: u.email,
      phone: u.phone,
      role: u.role,
      account_status: 'ACTIVE',
    });

    if (profErr) {
      console.error(`Failed to provision profile for ${u.email}:`, profErr.message);
      process.exit(1);
    }

    console.log(`Provisioned ${u.role} profile: ${u.email}`);
  }
}

void seedDemoUsers();
