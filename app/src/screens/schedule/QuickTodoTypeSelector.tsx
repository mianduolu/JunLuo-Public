import { memo, useEffect, useState } from 'react';
import { InteractionManager } from 'react-native';

import type { TodoType } from '../../schedule/todoStore';
import { Segment } from '../../ui';

const TYPE_OPTIONS = [
  { value: 'normal', label: '普通任务' },
  { value: 'inhibit', label: '提醒自己别做' },
] as const;

export const QuickTodoTypeSelector = memo(function QuickTodoTypeSelector({
  onCommit,
  onImmediate,
  value,
}: {
  onCommit: (value: TodoType) => void;
  onImmediate: (value: TodoType) => void;
  value: TodoType;
}) {
  const [selected, setSelected] = useState(value);

  useEffect(() => setSelected(value), [value]);

  const choose = (next: TodoType) => {
    if (next === selected) return;
    setSelected(next);
    onImmediate(next);
    InteractionManager.runAfterInteractions(() => onCommit(next));
  };

  return <Segment label="任务类型" onChange={choose} options={TYPE_OPTIONS} value={selected} />;
});
