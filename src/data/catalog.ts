import type {
  ModuleInfo,
  ModelRecord,
  Project,
  SampleAsset,
  Template,
} from '../types';

export const APP_VERSION = '0.3.5';
export const WORKSPACE_STORAGE_KEY = 'creatorpilot.workspace.v1';

export const SAMPLE_ASSETS: Record<string, SampleAsset> = {
  orbital: {
    id: 'sample-orbital',
    name: 'Orbital ridge',
    url: './assets/orbital-drift.jpg',
    width: 1392,
    height: 752,
    prompt:
      'A lone explorer on a basalt ridge, watching a ringed planet burning through the dusk mist. Anamorphic lens, teal and amber dusk, cinematic sci-fi drama.',
  },
  aurea: {
    id: 'sample-aurea',
    name: 'Aurea campaign still',
    url: './assets/aurea-launch.jpg',
    width: 1184,
    height: 880,
    prompt:
      'Matte black wireless headphones resting on warm terracotta stone, soft editorial light, a lime gel glow in the background, premium campaign still.',
  },
  mara: {
    id: 'sample-mara',
    name: 'Mara portrait',
    url: './assets/mara-study.jpg',
    width: 880,
    height: 1184,
    prompt:
      'Portrait of a young explorer with short dark hair in a weathered orange utility jacket, standing in a misty greenhouse, soft window light, shallow depth of field.',
  },
  night: {
    id: 'sample-night',
    name: 'Night Line',
    url: './assets/night-line.jpg',
    width: 1392,
    height: 752,
    prompt:
      'A vintage coastal station in rain at night, wet platform reflections, tungsten lamps, a figure with a red umbrella walking into the distance.',
  },
};

export const TEMPLATES: Template[] = [
  {
    id: 'short-film',
    name: 'Short film',
    kind: 'Film',
    tagline: 'Script → shots → edit',
    description: 'Plan scenes, frame key shots and build a cinematic first cut.',
    cover: SAMPLE_ASSETS.orbital.url,
    prompt: SAMPLE_ASSETS.orbital.prompt,
    defaultName: 'A short film',
    accent: '#d6ff5f',
  },
  {
    id: 'product-campaign',
    name: 'Product campaign',
    kind: 'Campaign',
    tagline: 'Stills, copy and cutdowns',
    description: 'Shape a product launch from campaign stills to social clips.',
    cover: SAMPLE_ASSETS.aurea.url,
    prompt: SAMPLE_ASSETS.aurea.prompt,
    defaultName: 'Product launch',
    accent: '#ffb56b',
  },
  {
    id: 'character-study',
    name: 'Character study',
    kind: 'Character',
    tagline: 'One face, many frames',
    description: 'Collect references and explore a character in different scenes.',
    cover: SAMPLE_ASSETS.mara.url,
    prompt: SAMPLE_ASSETS.mara.prompt,
    defaultName: 'Character study',
    accent: '#9ed8ff',
  },
  {
    id: 'scene-study',
    name: 'Image set',
    kind: 'Moodboard',
    tagline: 'Explore one visual idea',
    description: 'Generate and compare variations around a single art direction.',
    cover: SAMPLE_ASSETS.night.url,
    prompt: SAMPLE_ASSETS.night.prompt,
    defaultName: 'Visual study',
    accent: '#d4b5ff',
  },
];

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

function sampleAsset(key: keyof typeof SAMPLE_ASSETS, addedAt: string) {
  const sample = SAMPLE_ASSETS[key];
  return {
    id: `asset-${sample.id}`,
    name: sample.name,
    url: sample.url,
    source: 'curated-sample' as const,
    width: sample.width,
    height: sample.height,
    addedAt,
  };
}

export function createSeedProjects(): Project[] {
  return [
    {
      id: 'sample-project-orbital',
      name: 'Orbital Drift',
      description: 'A quiet sci-fi short about the last signal from a distant moon.',
      kind: 'Film',
      templateId: 'short-film',
      cover: SAMPLE_ASSETS.orbital.url,
      prompt: SAMPLE_ASSETS.orbital.prompt,
      isSample: true,
      assets: [
        sampleAsset('orbital', hoursAgo(52)),
        sampleAsset('night', hoursAgo(50)),
      ],
      createdAt: hoursAgo(72),
      updatedAt: hoursAgo(3),
    },
    {
      id: 'sample-project-aurea',
      name: 'Aurea — Launch',
      description: 'Editorial product campaign for the new Aurea wireless headphones.',
      kind: 'Campaign',
      templateId: 'product-campaign',
      cover: SAMPLE_ASSETS.aurea.url,
      prompt: SAMPLE_ASSETS.aurea.prompt,
      isSample: true,
      assets: [sampleAsset('aurea', hoursAgo(29))],
      createdAt: hoursAgo(31),
      updatedAt: hoursAgo(9),
    },
    {
      id: 'sample-project-mara',
      name: 'Mara — Character Study',
      description: 'Reference pass for the lead explorer in a misty greenhouse world.',
      kind: 'Character',
      templateId: 'character-study',
      cover: SAMPLE_ASSETS.mara.url,
      prompt: SAMPLE_ASSETS.mara.prompt,
      isSample: true,
      assets: [sampleAsset('mara', hoursAgo(20))],
      createdAt: hoursAgo(24),
      updatedAt: hoursAgo(20),
    },
    {
      id: 'sample-project-night',
      name: 'Night Line',
      description: 'A rain-soaked station, a red umbrella and one last train.',
      kind: 'Moodboard',
      templateId: 'scene-study',
      cover: SAMPLE_ASSETS.night.url,
      prompt: SAMPLE_ASSETS.night.prompt,
      isSample: true,
      assets: [sampleAsset('night', hoursAgo(8))],
      createdAt: hoursAgo(10),
      updatedAt: hoursAgo(8),
    },
  ];
}

export const MODEL_CATALOG: ModelRecord[] = [
  {
    id: 'sdxl-base-1.0',
    name: 'SDXL Base 1.0',
    family: 'SDXL',
    task: 'Image',
    version: '1.0',
    description: 'Text-to-image base model for concept frames and cinematic stills.',
    sizeGb: 6.9,
    requirements: {
      vramGb: 10,
      ramGb: 16,
      diskGb: 8,
      runtime: 'diffusers · PyTorch (CUDA / XPU / CPU)',
    },
    license: {
      name: 'CreativeML OpenRAIL++-M',
      url: 'https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/blob/main/LICENSE.md',
      commercialUse: 'yes',
      redistribution: 'yes',
      modification: 'yes',
      notes: 'Use-based restrictions apply. Review the licence text before redistribution.',
    },
    source: 'Stability AI',
    hashStatus: 'not-present',
    compatibility: 'unchecked',
    builtin: true,
    active: false,
  },
  {
    id: 'ltx-video-0.9',
    name: 'LTX-Video 0.9',
    family: 'LTX-Video',
    task: 'Video',
    version: '0.9',
    description: 'Open-weight video candidate for short image-to-video and text-to-video clips.',
    sizeGb: 9.2,
    requirements: {
      vramGb: 12,
      ramGb: 24,
      diskGb: 12,
      runtime: 'PyTorch · CUDA / XPU / CPU',
    },
    license: {
      name: 'Model card terms — review required',
      url: '',
      commercialUse: 'review',
      redistribution: 'review',
      modification: 'review',
      notes: 'Confirm the checkpoint terms and redistribution position before packaging.',
    },
    source: 'Lightricks (candidate)',
    hashStatus: 'not-present',
    compatibility: 'unchecked',
    compatibilityNote: '12 GB VRAM is a planning estimate. Benchmark on 8 GB before enabling.',
    builtin: true,
    active: false,
  },
  {
    id: 'real-esrgan-x4plus',
    name: 'Real-ESRGAN x4plus',
    family: 'Real-ESRGAN',
    task: 'Upscaling',
    version: 'x4plus',
    description: 'Tile-friendly image upscaler for finished stills and keyframes.',
    sizeGb: 0.06,
    requirements: {
      vramGb: 2,
      ramGb: 8,
      diskGb: 0.2,
      runtime: 'PyTorch · CUDA / CPU',
    },
    license: {
      name: 'BSD-3-Clause',
      url: 'https://github.com/xinntao/Real-ESRGAN/blob/master/LICENSE',
      commercialUse: 'yes',
      redistribution: 'yes',
      modification: 'yes',
      notes: 'Review third-party dependencies before distribution.',
    },
    source: 'xinntao / Real-ESRGAN',
    hashStatus: 'not-present',
    compatibility: 'unchecked',
    builtin: true,
    active: false,
  },
  {
    id: 'piper-en-lessac-medium',
    name: 'Piper — Lessac Medium',
    family: 'Piper',
    task: 'Speech',
    version: 'en_US-lessac-medium',
    description: 'Compact local text-to-speech voice for narration drafts.',
    sizeGb: 0.06,
    requirements: {
      vramGb: 0,
      ramGb: 2,
      diskGb: 0.2,
      runtime: 'ONNX Runtime · CPU',
    },
    license: {
      name: 'MIT runtime · voice terms — review required',
      url: '',
      commercialUse: 'review',
      redistribution: 'review',
      modification: 'review',
      notes: 'Confirm the runtime and voice dataset terms before redistribution.',
    },
    source: 'rhasspy / Piper (candidate)',
    hashStatus: 'not-present',
    compatibility: 'unchecked',
    builtin: true,
    active: false,
  },
];

export const MODULE_PAGES: Record<ModuleInfo['page'], ModuleInfo> = {
  video: {
    page: 'video',
    eyebrow: 'Video Studio',
    title: 'Motion, without',
    titleAccent: 'the cloud.',
    description:
      'Turn a prompt or a reference frame into a short clip, with settings that respect your hardware.',
    phase: 4,
    release: 'v0.4',
    capabilities: [
      'Text-to-video and image-to-video when the selected local model supports the task',
      'Duration, frame rate, dimensions, seed and motion controls',
      'Progress, cancellation and validated output files',
      'Upscaling and frame interpolation as separate steps',
    ],
    gate: 'One local video model must be benchmarked on the 8 GB RTX 3070 target before video controls are enabled.',
  },
  cinema: {
    page: 'cinema',
    eyebrow: 'Cinema Studio',
    title: 'Direct every',
    titleAccent: 'frame.',
    description:
      'Shape shots with structured camera, lighting and lens language, then carry that intent into your generation queue.',
    phase: 5,
    release: 'v0.5',
    capabilities: [
      'Shot presets for wide, medium, close-up, tracking, dolly and orbit shots',
      'Lighting and visual style presets with aspect-ratio guidance',
      'Structured shot metadata stored with every scene',
      'Clear labels when a camera control only guides the prompt',
    ],
    gate: 'Storyboard, shot and reference data structures must pass project recovery tests first.',
  },
  storyboard: {
    page: 'storyboard',
    eyebrow: 'Storyboard',
    title: 'From script to',
    titleAccent: 'shot list.',
    description:
      'Break a script into scenes and shots. Attach location, action, camera intent and references to every card.',
    phase: 5,
    release: 'v0.5',
    capabilities: [
      'Script-to-scene and scene-to-shot breakdown',
      'Shot cards with action, location, time and camera intent',
      'Reference images and continuity warnings',
      'Scene-level generation queue for multi-shot drafts',
    ],
    gate: 'The scene and shot data model must be versioned and included in project archive tests.',
  },
  characters: {
    page: 'characters',
    eyebrow: 'Character Studio',
    title: 'Faces that stay',
    titleAccent: 'in character.',
    description:
      'Keep a reusable profile for every cast member: references, wardrobe, traits and approved prompt snippets.',
    phase: 6,
    release: 'v0.6',
    capabilities: [
      'Character profiles with descriptions and wardrobe notes',
      'Reusable reference images and prompt snippets',
      'Identity-adapter and reference-conditioning hooks where supported',
      'Consistency warnings when a scene reference is missing',
    ],
    gate: 'Reference assets must relink correctly after a project is moved or archived.',
  },
  marketing: {
    page: 'marketing',
    eyebrow: 'Marketing Studio',
    title: 'Campaigns, ready',
    titleAccent: 'to ship.',
    description:
      'Build product stories from a brand kit, copy fields and templates, then adapt one idea for every placement.',
    phase: 6,
    release: 'v0.6',
    capabilities: [
      'Product asset library, brand kit and campaign copy fields',
      'Templates for showcases, feature highlights and launch teasers',
      'Platform-specific aspect ratios and campaign variations',
      'Disclosure labels and provenance notes for synthetic media',
    ],
    gate: 'Brand assets, copy presets and disclosure fields must be included in exported project manifests.',
  },
  audio: {
    page: 'audio',
    eyebrow: 'Voice & Audio',
    title: 'A voice for every',
    titleAccent: 'scene.',
    description:
      'Create narration locally, shape sound on a waveform and align every line to the cut.',
    phase: 7,
    release: 'v0.6',
    capabilities: [
      'Local text-to-speech with voice, speed and pitch controls',
      'Narration import and scene-level timing alignment',
      'Trim, gain, fades, ducking and mixed audio export',
      'Consent and provenance safeguards for voice references',
    ],
    gate: 'A verified Piper voice pack must generate a narration line with the network disabled.',
  },
  editor: {
    page: 'editor',
    eyebrow: 'Video Editor',
    title: 'Cut, arrange,',
    titleAccent: 'export.',
    description:
      'Assemble stills, clips, titles and sound on a non-destructive timeline and render through local FFmpeg.',
    phase: 8,
    release: 'v0.7',
    capabilities: [
      'Multi-track timeline for video, image, title, subtitle and audio',
      'Non-destructive trim, split, move, reorder and transitions',
      'Proxy previews and audio mixing',
      'Export presets for common aspect ratios, codecs and quality levels',
    ],
    gate: 'FFmpeg packaging and codec licensing must be reviewed before the export renderer is enabled.',
  },
  workflows: {
    page: 'workflows',
    eyebrow: 'Workflow Studio',
    title: 'Create once.',
    titleAccent: 'Run it again.',
    description:
      'Save the steps that work for you and reuse them across projects, batches and future campaigns.',
    phase: 8,
    release: 'v0.7',
    capabilities: [
      'Reusable presets for every studio module',
      'Sequential job graphs with explicit inputs and outputs',
      'Batch pipelines for repeatable production runs',
      'Visual node editing once the core job runner is stable',
    ],
    gate: 'Every step must use a real adapter and validate its output before the next step starts.',
  },
};
