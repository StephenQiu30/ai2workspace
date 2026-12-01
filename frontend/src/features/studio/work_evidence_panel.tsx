'use client';

import {useRef, useState} from 'react';
import {isAxiosError} from 'axios';
import {Button} from '@/components/ui/button';
import {Text} from '@/components/layout/typography';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  workPublicReadEvidence,
  workPublicSearchEvidence,
  workRemixReadEvidence,
  workRemixSearchEvidence,
} from '@/services/generated/api/works';
import {EvidencePanel} from './knowledge_panel';

export function WorkEvidencePanel({
  workId,
  remix = false,
}: {
  workId: string;
  remix?: boolean;
}) {
  return (
    <WorkPanel key={workId + String(remix)} workId={workId} remix={remix} />
  );
}
function WorkPanel({workId, remix}: {workId: string; remix: boolean}) {
  const reading = useRef(0);
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<Api.ProductionEvidence>();
  const [error, setError] = useState('');
  const search = remix ? workRemixSearchEvidence : workPublicSearchEvidence;
  const read = remix ? workRemixReadEvidence : workPublicReadEvidence;
  return (
    <>
      <EvidencePanel
        title={remix ? '二创参考资料' : '公开设定'}
        search={(query) => search({workId}, {query})}
        citation={(item, denied) => (
          <Button
            variant="link"
            className="w-fit px-0"
            onClick={async () => {
              const attempt = ++reading.current;
              setSource(undefined);
              setError('');
              setOpen(true);
              try {
                const opened = await read(
                  {workId},
                  {
                    sourceId: item.sourceId,
                    sourceVersionId: item.sourceVersionId,
                    locator: item.locator,
                  },
                );
                if (attempt === reading.current) setSource(opened);
              } catch (cause) {
                if (attempt !== reading.current) return;
                if (
                  isAxiosError(cause) &&
                  [401, 403].includes(cause.response?.status ?? 0)
                ) {
                  setOpen(false);
                  denied();
                } else {
                  setError('暂时无法读取原文，请重试。');
                }
              }
            }}
          >
            {item.title} · 打开原文
          </Button>
        )}
      />
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) reading.current++;
          setOpen(next);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{source?.title ?? '引用原文'}</DialogTitle>
            <DialogDescription>
              {source
                ? `版本 ${source.sourceVersionId} · 第 ${source.locator.slice(6)} 段`
                : error || '正在读取…'}
            </DialogDescription>
          </DialogHeader>
          {source && (
            <Text as="p" className="whitespace-pre-wrap">
              {source.excerpt}
            </Text>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
