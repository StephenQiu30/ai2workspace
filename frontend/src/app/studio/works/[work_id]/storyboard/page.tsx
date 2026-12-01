import {EpisodePage, type EpisodeProps} from '@/features/studio/episode_page';

export default function Page(props: EpisodeProps) {
  return <EpisodePage {...props} section="storyboard" />;
}
