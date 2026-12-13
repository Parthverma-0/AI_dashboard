import { Paperclip } from 'lucide-react';
import { useState } from 'react';
import { Button, ErrorNote } from '../../components/ui';
import { supabase } from '../../lib/supabase';

/** Attachments are private; a short-lived link is issued only to users allowed to read the subject. */
export function AttachmentLink({ path }: { path: string }) {
  const [error, setError] = useState<unknown>(null);
  const open = async () => {
    setError(null);
    const { data, error: failed } = await supabase.storage.from('materials').createSignedUrl(path, 300);
    if (failed) setError(failed);
    else window.open(data.signedUrl, '_blank', 'noopener');
  };
  return (
    <div className="mt-3">
      <Button size="sm" onClick={() => void open()}><Paperclip className="size-3.5" /> Open attachment</Button>
      <div className="mt-2"><ErrorNote error={error} /></div>
    </div>
  );
}
