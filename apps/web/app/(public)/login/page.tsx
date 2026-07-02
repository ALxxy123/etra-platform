'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { loginSchema, type LoginInput } from '@etra/validators';
import { useAuth } from '../../../hooks/useAuth';
import { AuthCard, Field, SubmitButton } from '../../../components/auth/AuthCard';

export default function LoginPage() {
  const { login } = useAuth();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });

  return (
    <AuthCard title="تسجيل الدخول" subtitle="مرحباً بعودتك إلى إترا">
      <form onSubmit={handleSubmit((v) => login.mutate(v))}>
        <Field label="البريد الإلكتروني" error={errors.email?.message}>
          <input type="email" autoComplete="email" {...register('email')} />
        </Field>
        <Field label="كلمة المرور" error={errors.password?.message}>
          <input type="password" autoComplete="current-password" {...register('password')} />
        </Field>
        {login.isError && (
          <p style={{ color: 'var(--color-error)', fontSize: 'var(--fs-small)' }}>
            بيانات الدخول غير صحيحة
          </p>
        )}
        <SubmitButton loading={login.isPending}>دخول</SubmitButton>
      </form>
      <p style={{ textAlign: 'center', marginTop: 16, fontSize: 'var(--fs-small)' }}>
        ليس لديك حساب؟{' '}
        <Link href="/register" style={{ color: 'var(--color-primary)', fontWeight: 600 }}>
          أنشئ حساباً
        </Link>
      </p>
    </AuthCard>
  );
}
