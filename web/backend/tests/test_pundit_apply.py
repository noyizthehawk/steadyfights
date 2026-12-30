"""Pundit applications: prove the channel, admin approves, a placeholder
pundit's record moves to the real account. YouTube and email are faked."""
import asyncio

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from ..database import Base
from ..models import NotableExtraction, Pick, PunditApplication, UFCEvent, UFCFight, User
from ..routers import pundit_apply as pa

CH = "UC" + "a" * 22


def make_db():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    return sessionmaker(bind=engine)()


def user(db, name, **kw):
    u = User(email=kw.pop("email", f"{name}@x.com"), hashed_password="x", username=name, **kw)
    db.add(u); db.commit(); db.refresh(u)
    return u


@pytest.fixture
def channel(monkeypatch):
    """A fake YouTube: one channel whose description the test can edit."""
    state = {"description": "MMA breakdowns every week"}
    monkeypatch.setattr(pa.youtube, "channel_id_from_input", lambda text: CH if "kenny" in text.lower() else None)
    monkeypatch.setattr(pa.youtube, "fetch_channel", lambda cid: {
        "id": cid, "title": "Kenny MMA", "description": state["description"],
        "avatar": "http://img/k.jpg", "subscribers": 5000, "videos": 120,
    } if cid == CH else None)
    monkeypatch.setattr(pa.youtube, "fetch_channel_avatar", lambda cid: "http://img/k.jpg")
    sent = []

    async def fake_send(to, subject, html):
        sent.append((to, subject))
    monkeypatch.setattr(pa, "send_email", fake_send)
    monkeypatch.setattr(pa, "ADMIN_EMAIL", "admin@x.com")
    state["sent"] = sent
    return state


def test_full_flow_code_must_be_in_the_description(channel):
    db = make_db()
    me = user(db, "kenny")
    app = pa.apply(pa.ApplyRequest(channel="youtube.com/@kenny"), db, me)["application"]
    assert app["status"] == "unverified" and app["code"].startswith("SF-")

    # not in the description yet: refused, still unverified
    with pytest.raises(HTTPException) as e:
        asyncio.run(pa.verify(db, me))
    assert e.value.status_code == 400

    channel["description"] += f" {app['code']}"
    assert asyncio.run(pa.verify(db, me))["application"]["status"] == "pending"
    assert channel["sent"] == [("admin@x.com", "Pundit application: Kenny MMA")]

    asyncio.run(pa.approve(app["id"], db))
    db.refresh(me)
    assert me.is_notable and me.youtube_channel_id == CH and me.avatar_url == "http://img/k.jpg"
    assert channel["sent"][-1][0] == "kenny@x.com"


def test_unknown_channel_is_refused(channel):
    db = make_db()
    with pytest.raises(HTTPException) as e:
        pa.apply(pa.ApplyRequest(channel="@nobody"), db, user(db, "a"))
    assert e.value.status_code == 400


def test_channel_of_a_real_pundit_cannot_be_claimed(channel):
    db = make_db()
    user(db, "real", is_notable=True, youtube_channel_id=CH)
    with pytest.raises(HTTPException) as e:
        pa.apply(pa.ApplyRequest(channel="@kenny"), db, user(db, "impostor"))
    assert e.value.status_code == 409


def test_approving_claims_the_placeholder_record(channel):
    db = make_db()
    ph = user(db, "KennyOkoyeMMA", email="kennyokoyemma@notable.steadyfights.local",
              is_notable=True, youtube_channel_id=CH)
    ev = UFCEvent(title="UFC 1"); db.add(ev); db.commit()
    f1 = UFCFight(event_id=ev.id, fighter_a="A", fighter_b="B", winner="A")
    f2 = UFCFight(event_id=ev.id, fighter_a="C", fighter_b="D", winner="D")
    db.add_all([f1, f2]); db.commit()
    db.add_all([Pick(user_id=ph.id, fight_id=f1.id, picked="A"),
                Pick(user_id=ph.id, fight_id=f2.id, picked="C"),
                NotableExtraction(user_id=ph.id, event_id=ev.id, video_id="vid1")])
    me = user(db, "kenny")
    db.add(Pick(user_id=me.id, fight_id=f2.id, picked="D"))   # their own pick wins a clash
    db.commit()

    app = pa.apply(pa.ApplyRequest(channel="@kenny"), db, me)["application"]
    channel["description"] = app["code"]
    asyncio.run(pa.verify(db, me))
    out = asyncio.run(pa.approve(app["id"], db))

    assert out["picks_moved"] == 1
    picks = {p.fight_id: p.picked for p in db.query(Pick).filter(Pick.user_id == me.id)}
    assert picks == {f1.id: "A", f2.id: "D"}
    assert db.query(NotableExtraction).filter_by(user_id=me.id).count() == 1
    db.refresh(ph)
    assert not ph.is_notable and ph.youtube_channel_id is None
    assert db.query(Pick).filter_by(user_id=ph.id).count() == 0


def test_reject(channel):
    db = make_db()
    me = user(db, "kenny")
    app = pa.apply(pa.ApplyRequest(channel="@kenny"), db, me)["application"]
    channel["description"] = app["code"]
    asyncio.run(pa.verify(db, me))
    pa.reject(app["id"], db)
    assert db.get(PunditApplication, app["id"]).status == "rejected"
    db.refresh(me)
    assert not me.is_notable
