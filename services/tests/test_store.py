from common.store import load_schema


def test_schema_parses_every_table():
    schema = load_schema()
    assert len(schema) == 106
    assert schema["slot_locks"].partition == ["companion_id", "day"]
    assert schema["slot_locks"].clustering == ["slot_start"]
    assert schema["messages"].desc == {"message_id"}
    assert schema["otp_codes"].ttl == 600
    assert schema["users"].partition == ["user_id"]
