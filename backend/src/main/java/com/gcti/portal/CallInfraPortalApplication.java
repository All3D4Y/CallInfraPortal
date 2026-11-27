package com.gcti.portal;

import com.gcti.portal.ccp.config.CcpProperties;
import com.gcti.portal.config.GenesysProperties;
import com.gcti.portal.config.PortalProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.orm.jpa.HibernateJpaAutoConfiguration;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication(exclude = { HibernateJpaAutoConfiguration.class })
@EnableScheduling
@EnableConfigurationProperties({ GenesysProperties.class, PortalProperties.class, CcpProperties.class })
public class CallInfraPortalApplication {
    public static void main(String[] args) {
        SpringApplication.run(CallInfraPortalApplication.class, args);
    }
}
