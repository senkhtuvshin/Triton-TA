"""
The hosted model (LLM_PROVIDER=anthropic) is reached only through
llm_service.stream_chat() and _call(). These tests swap in a fake Anthropic
client, so they never call the real API or cost anything.
"""
from __future__ import annotations

from types import SimpleNamespace

import anthropic
import httpx2
import pytest

from services import llm_service


class FakeStream:
    def __init__(self, pieces, stop_reason="end_turn", fail_after=None):
        self.pieces, self.stop_reason, self.fail_after = pieces, stop_reason, fail_after

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    @property
    def text_stream(self):
        for i, p in enumerate(self.pieces):
            if self.fail_after is not None and i == self.fail_after:
                raise anthropic.APIConnectionError(request=httpx2.Request("POST", "https://api.anthropic.com"))
            yield p

    def get_final_message(self):
        return SimpleNamespace(stop_reason=self.stop_reason)


class FakeClient:
    def __init__(self, stream=None, reply=None):
        self.calls = []
        self._stream, self._reply = stream, reply
        self.messages = SimpleNamespace(stream=self._stream_call, create=self._create_call)

    def _stream_call(self, **kwargs):
        self.calls.append(kwargs)
        return self._stream

    def _create_call(self, **kwargs):
        self.calls.append(kwargs)
        if isinstance(self._reply, Exception):
            raise self._reply
        return self._reply


@pytest.fixture
def use_anthropic(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "anthropic")
    monkeypatch.delenv("ANTHROPIC_MODEL", raising=False)

    def install(client):
        monkeypatch.setattr(llm_service, "_anthropic_client", client)
        return client
    return install


def test_ollama_is_the_default(monkeypatch):
    monkeypatch.delenv("LLM_PROVIDER", raising=False)
    assert llm_service.provider() == "ollama"


def test_chat_streams_text_from_claude_haiku(use_anthropic):
    client = use_anthropic(FakeClient(stream=FakeStream(["What do ", "you think?"])))
    out = list(llm_service.stream_chat("system prompt", [{"role": "user", "content": "help"}]))

    assert out == ["What do ", "you think?"]
    call = client.calls[0]
    assert call["model"] == "claude-haiku-5-5"
    assert call["system"] == "system prompt"
    assert call["messages"] == [{"role": "user", "content": "help"}]
    assert call["max_tokens"] == llm_service.CHAT_MAX_TOKENS
    # Sampling parameters are rejected by current models; make sure none are sent
    assert not {"temperature", "top_p", "top_k"} & call.keys()


def test_model_can_be_changed_with_a_setting(use_anthropic, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_MODEL", "claude-sonnet-5-5")
    client = use_anthropic(FakeClient(stream=FakeStream(["ok"])))
    list(llm_service.stream_chat("s", [{"role": "user", "content": "q"}]))
    assert client.calls[0]["model"] == "claude-sonnet-5-5"


def test_a_declined_request_gets_a_friendly_reply(use_anthropic):
    use_anthropic(FakeClient(stream=FakeStream([], stop_reason="refusal")))
    out = list(llm_service.stream_chat("s", [{"role": "user", "content": "q"}]))
    assert out == [llm_service.DECLINED_REPLY]


def test_an_api_failure_mid_answer_tells_the_student_instead_of_crashing(use_anthropic):
    use_anthropic(FakeClient(stream=FakeStream(["Partial ", "answer"], fail_after=1)))
    out = list(llm_service.stream_chat("s", [{"role": "user", "content": "q"}]))
    assert out[0] == "Partial "
    assert out[-1].endswith(llm_service.UNAVAILABLE_REPLY)


def test_single_call_returns_only_the_text(use_anthropic):
    reply = SimpleNamespace(stop_reason="end_turn", content=[
        SimpleNamespace(type="thinking", thinking=""),
        SimpleNamespace(type="text", text="  GREETING: ready to start?  "),
    ])
    use_anthropic(FakeClient(reply=reply))
    assert llm_service._call("prompt") == "GREETING: ready to start?"


def test_briefing_falls_back_to_a_plain_greeting_when_the_model_fails(use_anthropic):
    error = anthropic.APIConnectionError(request=httpx2.Request("POST", "https://api.anthropic.com"))
    use_anthropic(FakeClient(reply=error))
    greeting = llm_service.generate_briefing("MATH 20C", ["chain rule"], None, None)
    assert "chain rule" in greeting
