import 'dotenv/config';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';

const bootstrapSchema = z.object({
  BOOTSTRAP_ADMIN_EMAIL: z.string().email(),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().min(12, 'Admin password must be at least 12 characters'),
  BOOTSTRAP_ADMIN_NAME: z.string().min(2).default('Platform Administrator'),
});

async function bootstrapAdmin(): Promise<void> {
  const parsed = bootstrapSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('Missing or invalid bootstrap environment variables:');
    for (const issue of parsed.error.issues) {
      console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
    }
    process.exit(1);
  }

  const { BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD, BOOTSTRAP_ADMIN_NAME } =
    parsed.data;

  // Check if an active PLATFORM_ADMIN already exists
  const { data: existingAdmins, error: checkError } = await supabaseAdmin
    .from('profiles')
    .select('id, email')
    .eq('role', 'PLATFORM_ADMIN');

  if (checkError) {
    console.error('Failed to query existing admins:', checkError.message);
    process.exit(1);
  }

  if (existingAdmins && existingAdmins.length > 0) {
    console.log(
      `Platform admin already exists (${existingAdmins[0].email}). Skipping bootstrap.`
    );
    return;
  }

  // Create Auth user via Supabase Admin API
  const { data: authData, error: createError } = await supabaseAdmin.auth.admin.createUser({
    email: BOOTSTRAP_ADMIN_EMAIL,
    password: BOOTSTRAP_ADMIN_PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: BOOTSTRAP_ADMIN_NAME },
  });

  if (createError || !authData.user) {
    console.error('Failed to create Supabase auth user:', createError?.message);
    process.exit(1);
  }

  // Provision PLATFORM_ADMIN profile using service role (bypasses public restriction)
  const { error: profileError } = await supabaseAdmin.from('profiles').upsert({
    id: authData.user.id,
    full_name: BOOTSTRAP_ADMIN_NAME,
    email: BOOTSTRAP_ADMIN_EMAIL,
    role: 'PLATFORM_ADMIN',
    account_status: 'ACTIVE',
  });

  if (profileError) {
    console.error('Failed to provision admin profile:', profileError.message);
    process.exit(1);
  }

  console.log(`Successfully bootstrapped PLATFORM_ADMIN: ${BOOTSTRAP_ADMIN_EMAIL}`);
}

void bootstrapAdmin();
