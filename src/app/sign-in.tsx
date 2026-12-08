import { useLocalSearchParams } from 'expo-router';
import { AuthForm } from '@/components/AuthForm';

export default function SignIn() {
  const { mode } = useLocalSearchParams<{ mode?: 'signIn' | 'signUp' }>();
  return <AuthForm initialMode={mode === 'signUp' ? 'signUp' : 'signIn'} />;
}
