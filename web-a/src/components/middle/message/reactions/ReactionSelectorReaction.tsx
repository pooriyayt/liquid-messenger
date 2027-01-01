import { reactionAsset } from '../../../common/reactions/reactionAsset';
import { memo } from '../../../../lib/teact/teact';

import type { ApiAvailableReaction, ApiReaction } from '../../../../api/types';

import buildClassName from '../../../../util/buildClassName';
import { REM } from '../../../common/helpers/mediaDimensions';

import useFlag from '../../../../hooks/useFlag';
import useMedia from '../../../../hooks/useMedia';

import AnimatedSticker from '../../../common/AnimatedSticker';
import Icon from '../../../common/icons/Icon';

import styles from './ReactionSelectorReaction.module.scss';

const REACTION_SIZE = 2 * REM;

type OwnProps = {
  reaction: ApiAvailableReaction;
  isReady?: boolean;
  chosen?: boolean;
  noAppearAnimation?: boolean;
  isLocked?: boolean;
  onToggleReaction: (reaction: ApiReaction) => void;
};

const ReactionSelectorReaction = ({
  reaction,
  isReady,
  noAppearAnimation,
  chosen,
  isLocked,
  onToggleReaction,
}: OwnProps) => {
  const mediaAppearData = useMedia(
    reaction.appearAnimation?.id ? `sticker${reaction.appearAnimation.id}` : undefined,
    !isReady || noAppearAnimation || !reaction.appearAnimation?.id,
  );
  const mediaData = useMedia(
    reaction.selectAnimation?.id ? `document${reaction.selectAnimation.id}` : undefined,
    !isReady || noAppearAnimation || !reaction.selectAnimation?.id,
  );
  const staticIconData = useMedia(
    reaction.staticIcon?.id ? `document${reaction.staticIcon.id}` : undefined,
    !noAppearAnimation || !reaction.staticIcon?.id,
  );
  const [isAnimationLoaded, markAnimationLoaded] = useFlag();

  const [isFirstPlay, , unmarkIsFirstPlay] = useFlag(true);
  const [isActivated, activate, deactivate] = useFlag();

  function handleClick() {
    onToggleReaction(reaction.reaction);
  }

  return (
    <div
      className={buildClassName(styles.root, chosen && styles.chosen)}
      data-testid="reaction-option"
      onClick={handleClick}
      onMouseEnter={isReady && !isFirstPlay ? activate : undefined}
    >
      {noAppearAnimation && (
        staticIconData ? (
          <img
            className={styles.staticIcon}
            src={staticIconData}
            alt={reaction.reaction.emoticon}
            draggable={false}
          />
        ) : (
          <img
            className={styles.staticIcon}
            src={reactionAsset(reaction.reaction.emoticon)}
            alt={reaction.reaction.emoticon}
            draggable={false}
          />
        )
      )}
      {!isAnimationLoaded && !noAppearAnimation && (
        mediaAppearData ? (
          <AnimatedSticker
            key={reaction.appearAnimation?.id}
            tgsUrl={mediaAppearData}
            play={isFirstPlay}
            noLoop
            size={REACTION_SIZE}
            onEnded={unmarkIsFirstPlay}
            forceAlways
          />
        ) : (
          <img
            className={styles.staticIcon}
            src={reactionAsset(reaction.reaction.emoticon)}
            alt={reaction.reaction.emoticon}
            draggable={false}
          />
        )
      )}
      {!isFirstPlay && !noAppearAnimation && mediaData && (
        <AnimatedSticker
          key={reaction.selectAnimation?.id}
          tgsUrl={mediaData}
          play={isActivated}
          noLoop
          size={REACTION_SIZE}
          onLoad={markAnimationLoaded}
          onEnded={deactivate}
          forceAlways
        />
      )}
      {isLocked && (
        <Icon className={styles.lock} name="lock-filled" />
      )}
    </div>
  );
};

export default memo(ReactionSelectorReaction);
