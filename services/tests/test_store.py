from common.store import load_schema


def test_schema_parses_every_table():
    schema = load_schema()
    assert len(schema) == 117
    assert schema["slot_locks"].partition == ["companion_id", "day"]
    assert schema["slot_locks"].clustering == ["slot_start"]
    assert schema["messages"].desc == {"message_id"}
    assert schema["otp_codes"].ttl == 600
    assert schema["users"].partition == ["user_id"]


def test_time_ids_sort_in_the_order_they_were_made():
    """History and chat messages are sorted by these ids, also when different threads make them."""
    from concurrent.futures import ThreadPoolExecutor

    from common.web import time_id
    with ThreadPoolExecutor(8) as pool:
        ids = [pool.submit(time_id).result() for _ in range(2000)]
    assert [i.time for i in ids] == sorted({i.time for i in ids})
    assert all(i.version == 1 for i in ids) and len(set(ids)) == 2000
    import time
    assert abs((ids[-1].time - 0x01B21DD213814000) / 1e7 - time.time()) < 5
