export type InputType = 'press' | 'release';

export interface InputEvent {
  type: InputType;
  /** 输入到达时的歌曲时间（秒，已做延迟/偏移补偿） */
  tSong: number;
  /** 归一化压力 0..1（仅传感器） */
  p?: number;
}

export interface InputProvider {
  readonly label: string;
  /** 事件相对动作的额外投递延迟（秒）：判定器会推迟 Miss 到 note.t + 窗口 + 该值。键盘为 0，传感器约 0.6 */
  readonly lateGraceSec?: number;
  onEvent(cb: (e: InputEvent) => void): () => void;
  isDown(): boolean;
}
