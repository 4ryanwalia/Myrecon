"""Spotify display-name lookup: search rows are leads, Spotify's own page decides."""
import pytest

from services import spotify_lookup as s


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    monkeypatch.setattr(s, "_cache", s.OrderedDict())


ROWS = [
    {"url": "https://open.spotify.com/user/31zbuvzhd6mp2cjl3zeed7x2bamu", "title": "4ryanwalia on Spotify"},
    {"url": "https://open.spotify.com/playlist/4W2H", "title": "You listen to this beat - playlist by 4ryanwalia | Spotify"},
    {"url": "https://open.spotify.com/playlist/other", "title": "elist - playlist by Eliaz | Spotify"},
    {"url": "https://open.spotify.com/artist/7gb0", "title": "Jai Walia | Spotify"},
    {"url": "https://evil.example/user/x", "title": "4ryanwalia on Spotify"},
]


def test_candidates_take_profiles_and_only_credited_playlists():
    users, playlists = s.candidates("4ryanwalia", ROWS)
    assert users == ["31zbuvzhd6mp2cjl3zeed7x2bamu"]
    assert playlists == ["4W2H"]


def pages(mapping):
    def get(url, **_):
        return mapping.get(url, (404, ""))
    return get


def test_only_profiles_whose_page_shows_the_name_are_found(monkeypatch):
    monkeypatch.setattr(s, "search", lambda q: ROWS + [{"url": "https://open.spotify.com/user/stranger", "title": "x"}])
    monkeypatch.setattr(s, "_get", pages({
        "https://open.spotify.com/user/31zbuvzhd6mp2cjl3zeed7x2bamu":
            (200, '<meta property="og:title" content="4ryanwalia"><meta property="og:image" content="https://i.scdn.co/a">'),
        "https://open.spotify.com/user/stranger": (200, '<meta property="og:title" content="Someone Else">'),
        "https://open.spotify.com/playlist/4W2H": (200, 'href="https://open.spotify.com/user/31zbuvzhd6mp2cjl3zeed7x2bamu"'),
    }))
    result = s.lookup("4ryanwalia")
    assert result["status"] == "found"
    assert [p["user_id"] for p in result["profiles"]] == ["31zbuvzhd6mp2cjl3zeed7x2bamu"]
    assert result["profiles"][0]["image"] == "https://i.scdn.co/a"


def test_spaced_display_name_matches_a_joined_handle(monkeypatch):
    monkeypatch.setattr(s, "search", lambda q: [{"url": "https://open.spotify.com/user/abc", "title": "Aryan Walia on Spotify"}])
    monkeypatch.setattr(s, "_get", pages({"https://open.spotify.com/user/abc": (200, '<meta property="og:title" content="Aryan Walia">')}))
    assert s.lookup("aryanwalia")["profiles"][0]["display_name"] == "Aryan Walia"


def test_snippet_without_a_matching_page_is_not_found(monkeypatch):
    monkeypatch.setattr(s, "search", lambda q: [ROWS[0]])
    monkeypatch.setattr(s, "_get", pages({}))
    assert s.lookup("4ryanwalia") == {"status": "none", "profiles": []}


def test_challenge_pauses_duckduckgo_and_reports_unavailable(monkeypatch):
    monkeypatch.setattr(s, "_ddg_paused_until", 0.0)
    monkeypatch.setattr(s, "_next_query", 0.0)
    monkeypatch.setattr(s, "_google", lambda q: None)
    calls = []
    monkeypatch.setattr(s, "_get", lambda *a, **k: calls.append(a) or (202, "<script src='anomaly.js'>"))
    with pytest.raises(s.Unavailable):
        s.lookup("4ryanwalia")
    with pytest.raises(s.Unavailable):
        s.lookup("someoneelse")
    assert len(calls) == 1


def test_endpoint_validates_and_reports_unavailable(monkeypatch):
    import app as api
    monkeypatch.setattr(s, "lookup", lambda h: (_ for _ in ()).throw(s.Unavailable()))
    client = api.create_app().test_client()
    assert client.post("/api/spotify-lookup", json={"handle": "bad handle!"}).status_code == 422
    reply = client.post("/api/spotify-lookup", json={"handle": "4ryanwalia"})
    assert reply.status_code == 200
    assert reply.json["status"] == "unavailable"
