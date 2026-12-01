'use client';

import {useState, useTransition, type ReactNode} from 'react';
import {useRouter} from 'next/navigation';
import {isAxiosError} from 'axios';
import {Field, FieldLabel} from '@/components/ui/field';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import {Button} from '@/components/ui/button';
import {Text} from '@/components/layout/typography';
import {studioActionError} from './studio_action_error';

export function WorkField({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
    </Field>
  );
}
export function Choice({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: {id: string; label: string}[];
}) {
  return (
    <WorkField id={id} label={label}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="max-w-full">
          <SelectValue placeholder="请选择" />
        </SelectTrigger>
        <SelectContent>
          {options.map((x) => (
            <SelectItem key={x.id} value={x.id}>
              {x.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </WorkField>
  );
}
export function useEpisodeSave() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [conflict, setConflict] = useState(false);
  function run(action: () => Promise<void>, message: string) {
    setError('');
    setSuccess('');
    setConflict(false);
    start(async () => {
      try {
        await action();
        setSuccess(message);
        router.refresh();
      } catch (e) {
        if (isAxiosError(e) && e.response?.status === 409) {
          setConflict(true);
          setError('版本已更新。本页保留了未保存的编辑，请核对后再继续。');
          return;
        }
        setError(studioActionError(e, () => router.refresh()));
      }
    });
  }
  const feedback = (
    <>
      {error && (
        <Text as="p" role="alert">
          {error}
        </Text>
      )}
      {success && (
        <Text as="p" role="status">
          {success}
        </Text>
      )}
      {conflict && (
        <Button
          variant="outline"
          type="button"
          onClick={() => window.location.reload()}
        >
          放弃本页修改，载入最新版本
        </Button>
      )}
    </>
  );
  return {run, pending, feedback};
}
