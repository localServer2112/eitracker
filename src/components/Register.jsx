import { useAuth } from '@/context/AuthContext';
import AuthForm from './AuthForm';

export default function Register() {
  const { register } = useAuth();
  return (
    <AuthForm
      title="Create account"
      description="Use your email. Your administrator assigns freezers to your account."
      submitLabel="Create account"
      busyLabel="Creating account..."
      onSubmit={register}
      confirmPassword
      footer={{ text: 'Already have an account?', label: 'Sign in', to: '/login' }}
    />
  );
}
