import rainyPlatform from '../../../public/design/ip-incubation/rainy-platform.webp';
import scriptPhoto from '../../../public/design/ip-incubation/script.webp';
import storyboardPhoto from '../../../public/design/ip-incubation/storyboard.webp';
import soundPhoto from '../../../public/design/ip-incubation/sound.webp';

export const concept = {
  href: '/works/rain-before',
  title: '雨停之前',
  synopsis: '在一座常年下雨的山城，一位少年登上了最后一班列车。',
  image: {
    src: rainyPlatform.src,
    alt: '概念插画，少年站在雨后的山城月台，望着驶来的列车',
  },
  breakdown: [
    {
      stage: '剧本',
      anchor: 'script',
      title: '用一个动作，写出少年的犹豫',
      image: scriptPhoto.src,
      excerpt: '他站在月台，迟迟没有上车。',
      note: '把犹豫落到「迟迟没有上车」这个动作上，让镜头承担角色的情绪。',
    },
    {
      stage: '分镜',
      anchor: 'storyboard',
      title: '从列车远景，切到人物近景',
      image: storyboardPhoto.src,
      excerpt: '从列车远景切到人物近景，让停顿留在画面里。',
      note: '远景先交代月台与列车的距离，近景再把注意力移到人物的反应。',
    },
    {
      stage: '成片',
      anchor: 'sound',
      title: '让脚步声先于画面出现',
      image: soundPhoto.src,
      excerpt: '保留雨声，让脚步声先于画面出现。',
      note: '用连续的雨声衔接两个景别。脚步声先响，让观众在看到下一幕之前先感到人物的动作。',
    },
  ],
} as const;
