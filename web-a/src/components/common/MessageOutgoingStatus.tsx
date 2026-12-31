import { memo } from '../../lib/teact/teact';

import type { ApiMessageOutgoingStatus } from '../../api/types';

import { retryLiquidSend } from '../../api/liquid';

import Transition from '../ui/Transition';
import Icon from './icons/Icon';

import './MessageOutgoingStatus.scss';

type OwnProps = {
  status: ApiMessageOutgoingStatus;
  chatId?: string;
  messageId?: number;
};

enum Keys {
  failed, pending, succeeded, read,
}

const MessageOutgoingStatus = ({ status, chatId, messageId }: OwnProps) => {
  const handleRetryClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (status !== 'failed' || !chatId || !messageId) return;
    e.stopPropagation();
    void retryLiquidSend(chatId, messageId);
  };

  return (
    <div
      className="MessageOutgoingStatus"
      data-testid="message-status"
      data-status={status}
      role={status === 'failed' ? 'button' : undefined}
      tabIndex={status === 'failed' ? 0 : undefined}
      title={status === 'failed' ? 'Click to retry sending' : undefined}
      aria-label={status === 'failed' ? 'Retry sending message' : undefined}
      onClick={status === 'failed' ? handleRetryClick : undefined}
      onKeyDown={status === 'failed' ? (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && chatId && messageId) {
          e.preventDefault();
          e.stopPropagation();
          void retryLiquidSend(chatId, messageId);
        }
      } : undefined}
    >
      <Transition name="reveal" activeKey={Keys[status]} noHeavyAnimation>
        {status === 'failed' ? (
          <div className="MessageOutgoingStatus--failed lc-retry-trigger" data-testid="message-retry-icon">
            <Icon name="message-failed" />
          </div>
        ) : <Icon name={status === 'succeeded' ? 'check' : `message-${status}`} />}
      </Transition>
    </div>
  );
};

export default memo(MessageOutgoingStatus);
