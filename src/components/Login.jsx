import { useAuth } from '@/context/AuthContext';
import AuthForm from './AuthForm';

export default function Login() {
  const { login, notice } = useAuth();
  return (
    <AuthForm
      title="Sign in"
      description="Enter your credentials to access your freezers."
      submitLabel="Sign in"
      busyLabel="Signing in..."
      onSubmit={login}
      notice={notice}
      footer={{ text: 'New here?', label: 'Create an account', to: '/register' }}
    />
  );
}
