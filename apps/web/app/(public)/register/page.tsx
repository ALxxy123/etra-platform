'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { registerSchema, type RegisterInput } from '@etra/validators';
import { useAuth } from '../../../hooks/useAuth';
import { AuthCard, Field, SubmitButton } from '../../../components/auth/AuthCard';

export default function RegisterPage() {
  const { register: registerUser } = useAuth();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { role: 'STUDENT' },
  });

  return (
    <AuthCard title="إنشاء حساب" subtitle="انضم إلى منصة إترا التعليمية">
      <form onSubmit={handleSubmit((v) => registerUser.mutate(v))}>
        <Field label="الاسم الكامل" error={errors.fullName?.message}>
          <input type="text" autoComplete="name" {...register('fullName')} />
        </Field>
        <Field label="البريد الإلكتروني" error={errors.email?.message}>
          <input type="email" autoComplete="email" {...register('email')} />
        </Field>
        <Field label="رقم الجوال (اختياري)" error={errors.phone?.message}>
          <input type="tel" autoComplete="tel" {...register('phone')} />
        </Field>
        <Field label="كلمة المرور" error={errors.password?.message}>
          <input type="password" autoComplete="new-password" {...register('password')} />
        </Field>
        <Field label="نوع الحساب" error={errors.role?.message}>
          <select {...register('role')}>
            <option value="STUDENT">طالب</option>
            <option value="MENTOR">مرشد</option>
            <option value="AMBASSADOR">سفير</option>
          </select>
        </Field>
        {registerUser.isError && (
          <p style={{ color: 'var(--color-error)', fontSize: 'var(--fs-small)' }}>
            تعذّر إنشاء الحساب (قد يكون البريد مستخدماً)
          </p>
        )}
        <SubmitButton loading={registerUser.isPending}>إنشاء الحساب</SubmitButton>
      </form>
      <p style={{ textAlign: 'center', marginTop: 16, fontSize: 'var(--fs-small)' }}>
        لديك حساب؟{' '}
        <Link href="/login" style={{ color: 'var(--color-primary)', fontWeight: 600 }}>
          سجّل الدخول
        </Link>
      </p>
    </AuthCard>
  );
}
