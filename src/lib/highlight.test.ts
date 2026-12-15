import { describe, expect, it } from 'vitest';
import { highlightMatches } from './highlight';

describe('Preview match highlighting', () => {
  it('highlights every match and marks the active one', () => {
    const container = document.createElement('div');
    container.innerHTML = '<p>hello world hello</p><p>nothing here</p>';
    highlightMatches(container, 'hello', 1);

    const marks = container.querySelectorAll('mark.find-highlight');
    expect(marks).toHaveLength(2);
    expect(marks[1].className).toContain('find-highlight-active');
    expect(marks[0].className).not.toContain('find-highlight-active');
    expect(container.textContent).toBe('hello world hellonothing here');
  });

  it('removes old highlights on the next call and when the query is empty', () => {
    const container = document.createElement('div');
    container.innerHTML = '<p>one two one</p>';
    highlightMatches(container, 'one', 0);
    expect(container.querySelectorAll('mark.find-highlight')).toHaveLength(2);

    highlightMatches(container, 'two', 0);
    const marks = container.querySelectorAll('mark.find-highlight');
    expect(marks).toHaveLength(1);
    expect(marks[0].textContent).toBe('two');

    highlightMatches(container, '', 0);
    expect(container.querySelectorAll('mark.find-highlight')).toHaveLength(0);
    expect(container.textContent).toBe('one two one');
  });
});
