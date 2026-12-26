"""Run with the Aider Python environment and PYTHONPATH=resources/connector."""

import asyncio
import unittest
from unittest.mock import AsyncMock, Mock, patch

from connector import Connector, ReconnectBackoff


class ReconnectBackoffTest(unittest.TestCase):
  @patch('connector.time.monotonic')
  def test_increases_delay_across_successful_but_short_connections(self, clock):
    backoff = ReconnectBackoff()
    delays = []
    for index in range(8):
      clock.return_value = index * 2
      backoff.connected()
      clock.return_value += 0.25
      delays.append(backoff.disconnected())
    self.assertEqual(delays, [1, 2, 4, 8, 16, 30, 30, 30])

  @patch('connector.time.monotonic')
  def test_a_stable_session_resets_short_disconnects(self, clock):
    backoff = ReconnectBackoff()
    for index in range(3):
      clock.return_value = index * 2
      backoff.connected()
      clock.return_value += 0.25
      backoff.disconnected()
    self.assertEqual(backoff.disconnected(), 4)

    clock.return_value = 10
    backoff.connected()
    clock.return_value = 30
    self.assertEqual(backoff.disconnected(), ReconnectBackoff.DEFAULT_DELAY)


class ContextInfoEstimateTest(unittest.TestCase):
  def test_marks_only_the_partial_chat_history_as_estimated(self):
    for truncated in (False, True):
      with self.subTest(truncated=truncated):
        connector = Connector.__new__(Connector)
        connector.coder = Mock(repo_map=None)
        connector.coder.fmt_system_prompt.return_value = 'system'
        connector.coder.get_all_abs_files.return_value = []
        connector.coder.main_model.info = {'input_cost_per_token': 0.1}
        connector.coder.main_model.token_count.side_effect = [10, 5]
        connector.send_action = AsyncMock()

        messages = [{'role': 'user', 'content': 'sample'}]
        asyncio.run(connector.send_tokens_info(messages, [], truncated))
        info = connector.send_action.await_args.args[0]['info']
        self.assertEqual(info['chatHistory']['tokens'], 5)
        self.assertEqual(info['chatHistory'].get('tokensEstimated', False), truncated)
        self.assertNotIn('tokensEstimated', info['systemMessages'])
        self.assertNotIn('tokensEstimated', info['repoMap'])


if __name__ == '__main__':
  unittest.main()
