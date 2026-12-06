package org.example.mesh2.config;

import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Databases created before the "EN_ROUTE" status existed store the status column as a restricted
 * enum, which would reject the new value. Hibernate's "update" mode never alters existing columns,
 * so this relaxes them to plain text. It is a no-op on new databases and any failure is only logged.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class SchemaUpgradeRunner implements ApplicationRunner {
    private static final Logger logger = LoggerFactory.getLogger(SchemaUpgradeRunner.class);

    private final JdbcTemplate jdbc;

    public SchemaUpgradeRunner(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        for (String table : List.of("sos_alerts", "rescue_assignments")) {
            relaxStatusColumn(table);
        }
    }

    private void relaxStatusColumn(String table) {
        try {
            List<String> types = jdbc.queryForList(
                    "SELECT DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE UPPER(TABLE_NAME) = UPPER(?) AND UPPER(COLUMN_NAME) = 'STATUS'",
                    String.class, table);
            if (!types.isEmpty() && "ENUM".equalsIgnoreCase(types.get(0))) {
                jdbc.execute("ALTER TABLE " + table + " ALTER COLUMN status SET DATA TYPE VARCHAR(32)");
                logger.info("Upgraded {}.status to VARCHAR so new workflow statuses can be stored.", table);
            }
            List<String> checks = jdbc.queryForList(
                    "SELECT tc.CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc "
                            + "JOIN INFORMATION_SCHEMA.CHECK_CONSTRAINTS cc ON cc.CONSTRAINT_NAME = tc.CONSTRAINT_NAME "
                            + "AND cc.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA "
                            + "WHERE UPPER(tc.TABLE_NAME) = UPPER(?) AND tc.CONSTRAINT_TYPE = 'CHECK' "
                            + "AND UPPER(cc.CHECK_CLAUSE) LIKE '%STATUS%'",
                    String.class, table);
            for (String constraint : checks) {
                jdbc.execute("ALTER TABLE " + table + " DROP CONSTRAINT \"" + constraint + "\"");
                logger.info("Dropped outdated status check {} on {}.", constraint, table);
            }
        } catch (Exception ex) {
            logger.warn("Could not relax the status column on {} ({}). If an existing database rejects the "
                    + "EN_ROUTE status, delete the local H2 file or run the ALTER TABLE manually.", table, ex.getMessage());
        }
    }
}
