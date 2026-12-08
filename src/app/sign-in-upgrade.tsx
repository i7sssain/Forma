import { AuthForm } from '@/components/AuthForm';

/** Lets a local-only user create an account; their on-device data is uploaded to it. */
export default function SignInUpgrade() {
  return <AuthForm initialMode="signUp" upgrading />;
}
