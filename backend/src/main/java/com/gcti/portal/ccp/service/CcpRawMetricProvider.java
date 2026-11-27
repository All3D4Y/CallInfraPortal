package com.gcti.portal.ccp.service;

import com.gcti.portal.ccp.dto.CcpDtos.CcpCenterSummaryDto;
import com.gcti.portal.ccp.dto.CcpDtos.CcpRawMetricSnapshot;
import java.util.List;

/**
 * Core CCP 읽기 전용 인터페이스.
 * 독립 검증 모듈(.verify)은 오직 이 인터페이스만 참조하고 Core 패키지는 검증 모듈에 일체 의존하지 않는다.
 */
public interface CcpRawMetricProvider {
    List<CcpRawMetricSnapshot> listRawSnapshots(String customerFilter);
    CcpCenterSummaryDto getCenterSummarySnapshot(String customerName);
}
