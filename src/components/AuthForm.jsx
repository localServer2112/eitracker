import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

/* eslint-disable react/prop-types -- codebase does not use PropTypes */
export default function AuthForm({ title, description, submitLabel, busyLabel, onSubmit, confirmPassword, footer, notice }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (confirmPassword && password !== confirm) {
      setError('Passwords do not match');
      return;
    }
    setIsLoading(true);
    try {
      const result = await onSubmit({ username: email, email, password });
      if (result && !result.ok) setError(result.error || 'Something went wrong');
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4 flex-col gap-4">
      <Card className="w-full max-w-sm border-[#1a1a1a]/10">
        <CardHeader>
          <CardTitle className="text-2xl tracking-tight text-[#1a1a1a]">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>
          {notice && <p role="status" className="text-sm text-muted-foreground mb-3">{notice}</p>}
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {error && <p role="alert" className="text-destructive text-sm font-medium">{error}</p>}
            <Input
              type="text"
              autoComplete="username"
              placeholder="Email"
              aria-label="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="focus-visible:ring-[#1a1a1a]"
              required
            />
            <Input
              type="password"
              autoComplete={confirmPassword ? 'new-password' : 'current-password'}
              placeholder="Password"
              aria-label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="focus-visible:ring-[#1a1a1a]"
              required
            />
            {confirmPassword && (
              <Input
                type="password"
                autoComplete="new-password"
                placeholder="Confirm password"
                aria-label="Confirm password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="focus-visible:ring-[#1a1a1a]"
                required
              />
            )}
            <Button
              type="submit"
              className="w-full bg-[#1a1a1a] text-white hover:bg-[#1a1a1a]/90"
              disabled={isLoading}
            >
              {isLoading ? busyLabel : submitLabel}
            </Button>
          </form>
          {footer && (
            <p className="text-sm text-muted-foreground mt-4 text-center">
              {footer.text} <Link className="underline underline-offset-2 text-foreground" to={footer.to}>{footer.label}</Link>
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
