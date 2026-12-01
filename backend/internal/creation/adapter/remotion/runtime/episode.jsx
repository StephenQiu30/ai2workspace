import React from 'react';
import {
  AbsoluteFill,
  Composition,
  Html5Audio,
  Img,
  Series,
  registerRoot,
  staticFile,
} from 'remotion';

const fps = 25;
function timedShots(shots) {
  let elapsed = 0;
  let previousFrame = 0;
  return shots.map((shot) => {
    elapsed += shot.durationMs;
    const end = Math.max(previousFrame + 1, Math.round((elapsed * fps) / 1000));
    const frames = end - previousFrame;
    previousFrame = end;
    return {...shot, frames};
  });
}

function Episode({shots}) {
  return (
    <AbsoluteFill style={{backgroundColor: 'black'}}>
      <Series>
        {timedShots(shots).map((shot, index) => (
          <Series.Sequence durationInFrames={shot.frames} key={index}>
            <AbsoluteFill
              style={{justifyContent: 'center', alignItems: 'center'}}
            >
              <Img
                src={staticFile(shot.image)}
                style={{width: '100%', height: '100%', objectFit: 'contain'}}
              />
              <Html5Audio src={staticFile(shot.audio)} />
              <div
                style={{
                  position: 'absolute',
                  bottom: 28,
                  maxWidth: '90%',
                  backgroundColor: '#000b',
                  color: 'white',
                  padding: '4px 12px',
                  font: '28px sans-serif',
                  textAlign: 'center',
                  overflowWrap: 'anywhere',
                }}
              >
                {shot.subtitle}
              </div>
            </AbsoluteFill>
          </Series.Sequence>
        ))}
      </Series>
    </AbsoluteFill>
  );
}

function Root() {
  return (
    <Composition
      id="Episode"
      component={Episode}
      width={1280}
      height={720}
      fps={fps}
      defaultProps={{shots: []}}
      calculateMetadata={({props}) => ({
        durationInFrames: timedShots(props.shots).reduce(
          (n, shot) => n + shot.frames,
          0,
        ),
      })}
    />
  );
}
registerRoot(Root);
