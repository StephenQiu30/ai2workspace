'use client';

import Link from 'next/link';
import {useEffect, useRef, useState} from 'react';
import {Button} from '@/components/ui/button';
import {Card, CardContent, CardHeader, CardTitle} from '@/components/ui/card';
import {Layout} from '@/components/layout/layout';
import {Heading, Text} from '@/components/layout/typography';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {Label} from '@/components/ui/label';
import {Textarea} from '@/components/ui/textarea';
import {isAgentServiceDisabledError} from '@/features/assistant/assistant_helpers';
import {citationHref} from '@/features/studio/knowledge_paths';
import {
  studioAskKnowledge,
  studioCancelQuestion,
  studioGetQuestion,
  studioListQuestions,
} from '@/services/generated/api/studio';

type Scope = {workspaceId: string; ipId: string; workId?: string};
const messages: Record<string, string> = {
  running: '正在查证资料…',
  insufficient: '当前资料依据不足。',
  restricted: '来源权限或版本已变动，回答已隐藏。',
  cancelled: '问答已取消。',
  timeout: '问答超时，请重试。',
  interrupted: '问答已中断，请重试。',
  busy: '当前问答较多，请稍后重试。',
  conflict: '相关资料有多个版本，请核对原文。',
  index_pending: '资料正在建立索引，请稍后重试。',
  index_failed: '资料检索暂不可用，请重试。',
  invalid_answer: '回答的引用未通过核验，请重新提问。',
  agent_unavailable: '独立智能体服务未启用或暂不可用，仍可检索和阅读原文。',
  model_unavailable: '问答模型尚不可用。',
  budget_denied: '可用额度或调用限额不足，仍可检索和阅读原文。',
  usage_reconciled: '本次用量已核对，可重新提问。',
  usage_pending: '模型用量待核对，请保留本次运行编号。',
  failed: '问答未完成，请重试。',
};

export function KnowledgeQuestions(scope: Scope) {
  return <QuestionsForm key={JSON.stringify(scope)} {...scope} />;
}

function QuestionsForm({workspaceId, ipId, workId}: Scope) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<Api.QuestionSummary[]>([]);
  const [selected, setSelected] = useState('');
  const [view, setView] = useState<Api.QuestionView>();
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [reload, setReload] = useState(0);
  const pending = useRef<{fingerprint: string; key: string} | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    studioListQuestions({workspaceId, ipId, workId}, {signal: ctrl.signal})
      .then(setHistory)
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) {
          setError(
            isAgentServiceDisabledError(err)
              ? '当前环境未启用智能体服务，仍可检索和阅读原文。'
              : '暂时无法读取问答历史。',
          );
        }
      });
    return () => ctrl.abort();
  }, [workspaceId, ipId, workId, reload]);
  useEffect(() => {
    if (!selected) return;
    const ctrl = new AbortController();
    let poll: ReturnType<typeof setTimeout> | undefined;
    let version = 0;
    async function read() {
      const current = ++version;
      clearTimeout(poll);
      try {
        const row = await studioGetQuestion(
          {workspaceId, ipId, workId, runId: selected},
          {signal: ctrl.signal},
        );
        if (ctrl.signal.aborted || current !== version) return;
        setView(row);
        setError('');
        if (row.state === 'running') poll = setTimeout(read, 700);
      } catch (err: unknown) {
        if (ctrl.signal.aborted || current !== version) return;
        setView(undefined);
        setError(
          isAgentServiceDisabledError(err)
            ? '当前环境未启用智能体服务，仍可检索和阅读原文。'
            : '暂时无法读取这次回答。',
        );
      }
    }
    void read();
    window.addEventListener('focus', read);
    return () => {
      ctrl.abort();
      clearTimeout(poll);
      window.removeEventListener('focus', read);
    };
  }, [selected, workspaceId, ipId, workId, reload]);
  async function ask() {
    const text = question.trim();
    if (!text || sending) return;
    const previousId =
      view?.id === selected && view?.state === 'answered'
        ? selected
        : undefined;
    const fingerprint = JSON.stringify([text, previousId]);
    if (pending.current?.fingerprint !== fingerprint)
      pending.current = {fingerprint, key: crypto.randomUUID()};
    setSending(true);
    setError('');
    try {
      const result = await studioAskKnowledge(
        {workspaceId, ipId},
        {question: text, requestKey: pending.current.key, workId, previousId},
      );
      pending.current = null;
      setView(undefined);
      setSelected(result.id);
      setQuestion('');
      setReload((v) => v + 1);
    } catch (err: unknown) {
      setError(
        isAgentServiceDisabledError(err)
          ? '当前环境未启用智能体服务，仍可检索和阅读原文。'
          : '提问未确认，请重试。',
      );
    } finally {
      setSending(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">知识问答</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Layout
          as="form"
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void ask();
          }}
        >
          <Label htmlFor="knowledge-question">
            {view?.state === 'answered' ? '继续提问' : '问题'}
          </Label>
          <Textarea
            id="knowledge-question"
            maxLength={1024}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <Layout className="flex gap-2">
            <Button
              disabled={
                sending || !question.trim() || view?.state === 'running'
              }
              type="submit"
            >
              提问
            </Button>
            {view?.state === 'answered' && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setView(undefined);
                  setSelected('');
                }}
              >
                新问题
              </Button>
            )}
          </Layout>
        </Layout>
        {!!history.length && (
          <Layout className="flex flex-wrap items-center gap-2">
            <Label htmlFor="knowledge-history">历史问答</Label>
            <Select
              value={selected || undefined}
              onValueChange={(value) => {
                setView(undefined);
                setSelected(value);
                setError('');
              }}
            >
              <SelectTrigger id="knowledge-history" className="w-full max-w-sm">
                <SelectValue placeholder="选择问题" />
              </SelectTrigger>
              <SelectContent>
                {history.map((row) => (
                  <SelectItem key={row.id} value={row.id}>
                    {row.question}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Layout>
        )}
        {error && (
          <Layout role="alert">
            {error}{' '}
            <Button variant="link" onClick={() => setReload((v) => v + 1)}>
              刷新
            </Button>
          </Layout>
        )}
        {view && (
          <Layout as="article" aria-live="polite" className="grid gap-3">
            <Heading level={3} className="font-medium">
              {view.question}
            </Heading>
            {messages[view.state] && <Text as="p">{messages[view.state]}</Text>}
            {view.state === 'running' && (
              <Button
                variant="outline"
                className="w-fit"
                onClick={async () => {
                  try {
                    await studioCancelQuestion({
                      workspaceId,
                      ipId,
                      workId,
                      runId: view.id,
                    });
                    setReload((v) => v + 1);
                  } catch {
                    setError('取消未确认，请重试。');
                  }
                }}
              >
                取消问答
              </Button>
            )}
            {view.claims.map((claim, i) => (
              <Layout className="grid gap-1" key={i}>
                <Text as="p">{claim.text}</Text>
                <Text as="p" className="text-sm text-muted-foreground">
                  {claim.quote}
                </Text>
                <Link
                  className="w-fit underline"
                  prefetch={false}
                  href={citationHref(
                    {workspaceId, ipId, workId},
                    claim.citation,
                  )}
                >
                  打开原文 · 第 {claim.citation.locator.replace('chunk:', '')}{' '}
                  段
                </Link>
              </Layout>
            ))}
            {view.state === 'restricted' &&
              view.references.map((pin) => (
                <Text
                  as="p"
                  key={JSON.stringify(pin)}
                  className="break-all text-xs text-muted-foreground"
                >
                  原引用 {pin.sourceVersionId} · {pin.locator}
                </Text>
              ))}
            {view.state === 'usage_pending' && (
              <Text as="p" className="text-sm">
                运行编号 {view.id}
              </Text>
            )}
          </Layout>
        )}
      </CardContent>
    </Card>
  );
}
