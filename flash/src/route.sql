-- Register just the Flash action on the existing Song Studio request channel.
CREATE TRIGGER IF NOT EXISTS sioni_flash_v1_route
AFTER INSERT ON sioni_tasks
WHEN CASE WHEN json_valid(NEW.intent) THEN json_extract(NEW.intent,'$.action') END='ace-flash-v1'
BEGIN
  UPDATE sioni_tasks SET state='flash-ready' WHERE id=NEW.id;
END;
