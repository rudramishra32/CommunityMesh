package org.example.mesh2.sos;

import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SosStatusEventRepository extends JpaRepository<SosStatusEvent, Long> {
    List<SosStatusEvent> findBySosAlertIdInOrderByCreatedAtAscIdAsc(Collection<Long> sosAlertIds);
}
